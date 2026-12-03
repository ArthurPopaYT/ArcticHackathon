import { randomUUID } from "crypto";
import type { ScanInput, ScanReport, StreamEvent, StreamStage, IdentityWarning, SkippedSource } from "@/types/dossier";
import { updateReport } from "./store";
import {
  validateAnchorInput,
  extractClaimsAndPlan,
  evaluateEvidenceAndBuildDossier,
  type FetchedPageRecord,
  type TimeMachineRecord,
} from "./claude";
import {
  searchWeb,
  fetchPage,
  detectPaidPrSignals,
  type SearchResultItem,
} from "./keenable";
import { scoreEvidenceSignals, detectSyndicatedPrCopy, detectTwoActiveLives } from "./identity-graph";
import { runMultiPointTimeMachineAudit } from "./time-machine-audit";
import { inspectGitHubProfile, detectDegreeInflation, analyzeLinkGraph, toIdentityWarnings } from "./detectors";

function makeEvent(stage: StreamStage, message: string, detail?: string): StreamEvent {
  return {
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    stage,
    message,
    detail,
  };
}

async function withBoundedConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let idx = 0;

  async function worker() {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await fn(items[i]);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

export async function runVerificationPipeline(
  reportId: string,
  input: ScanInput,
  emit: (event: StreamEvent) => void
): Promise<ScanReport> {
  const streamLog: StreamEvent[] = [];

  function emitAndLog(stage: StreamStage, message: string, detail?: string): StreamEvent {
    const event = makeEvent(stage, message, detail);
    streamLog.push(event);
    emit(event);
    updateReport(reportId, { streamLog: [...streamLog] });
    return event;
  }

  try {
    // ── Step 1: INIT ─────────────────────────────────────────────────────────
    emitAndLog("INIT", "Starting verification pipeline…");

    const validation = validateAnchorInput(input);
    if (!validation.valid) {
      throw new Error(validation.error ?? "Invalid input: missing anchor.");
    }

    emitAndLog("INIT", "Input validated.", `Subject: ${input.name}`);

    // ── Detector: GitHub ──────────────────────────────────────────────────────
    const ghTarget =
      input.anchorUrl && /github\.com/i.test(input.anchorUrl)
        ? input.anchorUrl
        : (input.handle ?? "");
    const github = await inspectGitHubProfile(ghTarget);
    if (github.status === "ok") {
      emitAndLog(
        "INIT",
        `GitHub: @${github.username} (${github.originalReposCount} original / ${github.forkedReposCount} forked)`
      );
    } else {
      emitAndLog("INIT", `GitHub: ${github.status}`, github.note);
    }

    // ── Detector: Degree inflation ────────────────────────────────────────────
    const degree = detectDegreeInflation(
      [input.bioText, input.pdfText].filter(Boolean).join("\n")
    );
    if (degree.flagged) {
      emitAndLog("VERIFY", "Degree inflation pattern detected", degree.warningDetail);
    }

    // ── Step 2: EXTRACT ───────────────────────────────────────────────────────
    emitAndLog("EXTRACT", "Extracting claims and building search plan…");

    const plan = await extractClaimsAndPlan(input);

    emitAndLog(
      "EXTRACT",
      `Extracted ${plan.claims.length} claims, ${plan.searchQueries.length} search queries, ${plan.timeMachineChecks.length} time machine checks.`
    );

    // ── Step 3: SEARCH ────────────────────────────────────────────────────────
    emitAndLog("SEARCH", `Running ${plan.searchQueries.length} Keenable searches (max 3 concurrent)…`);

    const searchResults: Array<{ query: string; results: SearchResultItem[] }> = [];

    await withBoundedConcurrency(plan.searchQueries, 3, async (sq) => {
      emitAndLog("SEARCH", `Searching: ${sq.query}`);
      const res = await searchWeb(sq.query, { maxResults: 8 });
      searchResults.push({ query: sq.query, results: res.results });
      emitAndLog("SEARCH", `Got ${res.results.length} results for: ${sq.query}`, res.reason);
    });

    // Two-signal disambiguation: score and partition all search result URLs
    const deterministicSkipped: SkippedSource[] = [];
    const linkedUrls: string[] = [];
    const ambiguousUrls: string[] = [];
    const scoredUrlSeen = new Set<string>();

    for (const sr of searchResults) {
      for (const item of sr.results) {
        if (scoredUrlSeen.has(item.url)) continue;
        scoredUrlSeen.add(item.url);
        const sig = scoreEvidenceSignals(input, { url: item.url, title: item.title, snippet: item.snippet });
        if (sig.status === "LINKED") {
          linkedUrls.push(item.url);
        } else {
          ambiguousUrls.push(item.url);
          if (item.url !== input.anchorUrl?.trim()) {
            const detail = sig.matchedTerms.length
              ? `Only 1 signal matched (${sig.signals.join(", ")})`
              : "Name-only match (< 2 independent signals)";
            deterministicSkipped.push({ url: item.url, title: item.title, reason: "AMBIGUOUS_NAMESAKE", detail });
          }
        }
      }
    }

    emitAndLog("SEARCH", `URL partition: ${linkedUrls.length} linked, ${deterministicSkipped.length} ambiguous/skipped.`);

    // ── Step 4: TIME_MACHINE ──────────────────────────────────────────────────
    const timeMachineResults: TimeMachineRecord[] = [];

    if (plan.timeMachineChecks.length > 0) {
      emitAndLog("TIME_MACHINE", `Running ${plan.timeMachineChecks.length} historical checks…`);

      for (const check of plan.timeMachineChecks) {
        emitAndLog(
          "TIME_MACHINE",
          `Checking "${check.target}" as of ${check.asOfIso} for claim ${check.claimId}…`
        );

        const yearMatch = (check.claimedDate || check.asOfIso || "").match(/\b(19\d{2}|20\d{2})\b/);
        const claimedStartYear = yearMatch ? parseInt(yearMatch[1], 10) : 2022;

        const audit = await runMultiPointTimeMachineAudit(
          check.target || check.query,
          claimedStartYear,
          process.env.KEENABLE_API_KEY ?? ""
        );

        const record: TimeMachineRecord = {
          claimId: check.claimId,
          target: check.target,
          claimedDate: check.claimedDate,
          asOfIso: check.asOfIso,
          ok: audit.verdict !== "UNAVAILABLE",
          enabled: audit.snapshots.some((s) => s.error === "TIME_MACHINE_NOT_ENABLED") ? false : true,
          verdict: audit.verdict,
          auditSummary: audit.summary,
          snapshots: audit.snapshots.map((s) => ({
            asOfIso: s.asOfIso,
            foundInIndex: s.foundInIndex,
            title: s.title,
            url: s.url,
            error: s.error,
          })),
          results: audit.snapshots
            .filter((s) => s.foundInIndex && s.url)
            .map((s) => ({
              url: s.url!,
              title: s.title ?? check.target,
              snippet: s.snippet ?? "",
              capturedAt: s.acquiredAt ?? s.asOfIso,
            })) as SearchResultItem[],
        };
        timeMachineResults.push(record);

        emitAndLog("TIME_MACHINE", `${check.target}: ${audit.verdict}`, audit.summary);
      }
    } else {
      emitAndLog("TIME_MACHINE", "No historical checks required.");
    }

    // ── Step 5: FETCH ─────────────────────────────────────────────────────────
    // Build URL list: anchorUrl always first, LINKED URLs next, non-linked only if < 3 linked
    const urlSet = new Set<string>();
    if (input.anchorUrl?.trim()) urlSet.add(input.anchorUrl.trim());

    for (const url of linkedUrls) {
      if (urlSet.size >= 8) break;
      urlSet.add(url);
    }

    if (linkedUrls.length < 3) {
      for (const url of ambiguousUrls) {
        if (urlSet.size >= 8) break;
        urlSet.add(url);
      }
    }

    const urlsToFetch = Array.from(urlSet).slice(0, 8);
    emitAndLog("FETCH", `Fetching ${urlsToFetch.length} pages…`);

    const fetchedPages: FetchedPageRecord[] = [];

    await withBoundedConcurrency(urlsToFetch, 3, async (url) => {
      emitAndLog("FETCH", `Fetching: ${url}`);
      const res = await fetchPage(url);

      if (!res.ok) {
        emitAndLog("FETCH", `Failed to fetch: ${url}`, res.reason);
        return;
      }

      if (res.loginGated) {
        emitAndLog("FETCH", `LOGIN_GATED — skipping: ${url}`);
        fetchedPages.push({
          url,
          title: res.title,
          content: "",
          loginGated: true,
          statusCode: res.statusCode,
          paidPrFlags: [],
        });
        return;
      }

      const paidPrFlags = detectPaidPrSignals(url, res.content);
      if (paidPrFlags.length > 0) {
        emitAndLog("FETCH", `Paid PR signals detected on: ${url}`, paidPrFlags.join(", "));
      }

      fetchedPages.push({
        url,
        title: res.title,
        content: res.content,
        loginGated: false,
        statusCode: res.statusCode,
        paidPrFlags,
      });
    });

    emitAndLog("FETCH", `Fetched ${fetchedPages.length} pages (${fetchedPages.filter((p) => p.loginGated).length} login-gated).`);

    // Syndicated PR copy detection
    const syndicationClusters = detectSyndicatedPrCopy(
      fetchedPages
        .filter((p) => !p.loginGated && p.content)
        .map((p) => ({ url: p.url, title: p.title, content: p.content }))
    );

    const syndicationWarnings: IdentityWarning[] = [];
    for (const cluster of syndicationClusters) {
      if (cluster.hosts.length >= 2) {
        for (const page of fetchedPages) {
          if (cluster.urls.includes(page.url)) {
            page.paidPrFlags.push(
              `Syndicated PR Copy (${cluster.hosts.length} sites, ${Math.round(cluster.score * 100)}% match)`
            );
          }
        }
        emitAndLog(
          "FETCH",
          `Syndicated PR copy detected across ${cluster.hosts.length} sites`,
          `Hosts: ${cluster.hosts.join(", ")}`
        );
        syndicationWarnings.push({
          type: "PAID_AUTHORITY_ONLY",
          severity: "HIGH",
          title: `Syndicated paid PR copy detected across ${cluster.hosts.length} sites`,
          detail: `Hosts: ${cluster.hosts.join(", ")}`,
        });
      }
    }

    // Two active lives — LINKED pages only
    const linkedLifePages = fetchedPages.filter(
      (p) =>
        !p.loginGated &&
        p.content &&
        (p.url === input.anchorUrl?.trim() ||
          scoreEvidenceSignals(input, { url: p.url, title: p.title, snippet: p.content.slice(0, 1500) }).status ===
            "LINKED")
    );

    const twoActiveLivesWarnings = detectTwoActiveLives(linkedLifePages, input.companyOrOrg);
    if (twoActiveLivesWarnings.length > 0) {
      emitAndLog(
        "VERIFY",
        `Two active lives detected: ${twoActiveLivesWarnings.length} warning(s)`,
        twoActiveLivesWarnings.map((w) => w.title).join("; ")
      );
    }

    // ── Detector: Link graph ──────────────────────────────────────────────────
    const linkGraph = analyzeLinkGraph(
      input.anchorUrl,
      fetchedPages.map((p) => p.url),
      [github.username, input.handle].filter((v): v is string => Boolean(v?.trim()))
    );
    if (linkGraph.paidPrRisk || linkGraph.circularShellRisk || linkGraph.oneWayLinkRisk) {
      emitAndLog("VERIFY", "Link graph flags detected", linkGraph.notes.join(" "));
    }

    // ── Step 6: VERIFY ────────────────────────────────────────────────────────
    emitAndLog("VERIFY", "Evaluating evidence and building dossier…");

    const dossier = await evaluateEvidenceAndBuildDossier({
      input,
      claims: plan.claims,
      searchResults,
      fetchedPages,
      timeMachineResults,
      detectorBundle: { github, degree, linkGraph },
    });

    // Merge deterministic skipped sources (deduplicate by url)
    const skippedByUrl = new Map<string, SkippedSource>();
    for (const s of dossier.skippedSources) skippedByUrl.set(s.url, s);
    for (const s of deterministicSkipped) {
      if (!skippedByUrl.has(s.url)) skippedByUrl.set(s.url, s);
    }
    const mergedSkippedSources = Array.from(skippedByUrl.values());

    // Merge identity warnings (deduplicate by type+title)
    const detectorWarnings = toIdentityWarnings({ github, degree, linkGraph });
    const warningSeen = new Set(dossier.identityWarnings.map((w) => `${w.type}|${w.title}`));
    const mergedIdentityWarnings = [...dossier.identityWarnings];
    for (const w of [...syndicationWarnings, ...twoActiveLivesWarnings, ...detectorWarnings]) {
      const key = `${w.type}|${w.title}`;
      if (!warningSeen.has(key)) {
        warningSeen.add(key);
        mergedIdentityWarnings.push(w);
      }
    }

    const paidAuthorityDetected =
      dossier.paidAuthorityDetected || syndicationWarnings.length > 0 || linkGraph.paidPrRisk;

    const mergedSummary = {
      ...dossier.summary,
      namesakeSkippedCount: mergedSkippedSources.filter((s) => s.reason === "AMBIGUOUS_NAMESAKE").length,
      loginGatedSkippedCount: mergedSkippedSources.filter((s) => s.reason === "LOGIN_GATED").length,
      paidAuthorityCount: dossier.claims.filter((c) => c.paidAuthorityFlag).length,
    };

    const finalReport = updateReport(reportId, {
      status: "COMPLETED",
      claims: dossier.claims,
      skippedSources: mergedSkippedSources,
      identityWarnings: mergedIdentityWarnings,
      paidAuthorityDetected,
      summary: mergedSummary,
      streamLog,
    });

    emitAndLog(
      "DONE",
      `Verification complete. ${mergedSummary.totalClaims} claims evaluated.`,
      `Verified: ${mergedSummary.verifiedCount}, Unverifiable: ${mergedSummary.privateUnverifiableCount}, Contradicted: ${mergedSummary.contradictedCount}`
    );

    return finalReport!;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitAndLog("ERROR", `Verification failed: ${message}`);
    const failed = updateReport(reportId, {
      status: "FAILED",
      error: message,
      streamLog,
    });
    throw err;
    return failed!;
  }
}
