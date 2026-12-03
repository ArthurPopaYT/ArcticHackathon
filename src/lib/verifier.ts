import { randomUUID } from "crypto";
import type { ScanInput, ScanReport, StreamEvent, StreamStage, IdentityWarning, SkippedSource } from "@/types/dossier";
import { updateReport, putReport } from "./store";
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
import {
  scoreEvidenceSignals,
  detectSyndicatedPrCopy,
  detectTwoActiveLives,
  extractProjectTerms,
} from "./identity-graph";
import { runMultiPointTimeMachineAudit } from "./time-machine-audit";
import { inspectGitHubProfile, detectDegreeInflation, analyzeLinkGraph, toIdentityWarnings } from "./detectors";
import {
  checkDomainRegistrationRdap,
  checkArxivAuthor,
  checkPackageRegistries,
  registrableDomain,
  type DomainRegistrationResult,
  type ArxivAuthorResult,
  type PackageCheck,
} from "./registry-detectors";
import {
  checkFinnishPrhCompany,
  checkSecEdgarEntity,
  normalizeCompanyName,
  checkWaybackFirstCapture,
  toAnchorDates,
  type PrhCompanyResult,
  type SecEdgarResult,
  type WaybackResult,
} from "./corporate-registries";
import { auditTimelineConsistency, type TimelineAuditResult } from "./timeline-engine";
import { inspectCommitForensics, type CommitForensicsResult } from "./commit-forensics";
import { inspectBuilderPlatforms, type BuilderPlatformsResult } from "./social-forensics";
import { computeScanTelemetry } from "./telemetry";
import { getFallbackReport } from "./demo-fallback";
import { applyThirdPartyPrivacy, containsNamePhrase, isPersonProfileUrl, urlWords } from "./third-party-privacy";
import { isUnlawfulInterviewQuestion } from "./claim-scope";
import { applyNamesakeGuard } from "./namesake-guard";

const KNOWN_CATEGORIES = new Set<string>([
  "WORK", "STARTUP", "EDUCATION", "OPEN_SOURCE", "PRESS", "AWARD", "OTHER",
]);
import { DEMO_PRESETS } from "@/config/presets";

const SHARED_HOSTS = new Set([
  "github.com",
  "gitlab.com",
  "linkedin.com",
  "x.com",
  "twitter.com",
  "medium.com",
  "substack.com",
  "youtube.com",
  "prnewswire.com",
  "globenewswire.com",
  "accesswire.com",
  "businesswire.com",
  "einpresswire.com",
  // Aggregators: their domain age says nothing about the candidate's company.
  "crunchbase.com",
  "wikipedia.org",
  "wellfound.com",
  "angel.co",
  "producthunt.com",
  "pitchbook.com",
  "dealroom.co",
]);

const HARD_OUTAGE_PATTERN =
  /API_KEY|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|TimeoutError|fetch failed|overloaded|502|503|504|429|authentication_error|EAI_AGAIN|EVALUATION_UNPARSEABLE/i;

function normalizePresetName(s: string | undefined): string {
  return (s ?? "").replace(/\(fictional\)/gi, "").replace(/\s+/g, " ").trim().toLowerCase();
}

function normalizeHandle(s: string | undefined): string {
  return (s ?? "").trim().replace(/^@/, "").toLowerCase();
}

function pickRegistryDomain(candidates: Array<string | undefined>): string | undefined {
  for (const c of candidates) {
    if (!c?.trim()) continue;
    const domain = registrableDomain(c);
    if (!domain || !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(domain)) continue;
    if (SHARED_HOSTS.has(domain)) continue;
    return domain;
  }
  return undefined;
}

function earliestYear(values: Array<string | undefined>): number | undefined {
  const years: number[] = [];
  for (const v of values) {
    for (const m of (v ?? "").match(/\b(19\d{2}|20\d{2})\b/g) ?? []) years.push(parseInt(m, 10));
  }
  return years.length > 0 ? Math.min(...years) : undefined;
}

function mergeUsageByModel(
  into: Record<string, { inputTokens: number; outputTokens: number }>,
  from?: Record<string, { inputTokens: number; outputTokens: number }>
): void {
  for (const [model, u] of Object.entries(from ?? {})) {
    const m = into[model] ?? (into[model] = { inputTokens: 0, outputTokens: 0 });
    m.inputTokens += u.inputTokens;
    m.outputTokens += u.outputTokens;
  }
}

function makeEvent(stage: StreamStage, message: string, detail?: string): StreamEvent {
  return {
    id: randomUUID(),
    timestamp: new Date().toISOString(),
    stage,
    message,
    detail,
  };
}

/**
 * Marks a promise that is started early and awaited later as handled, so a rejection
 * while other stages are still running never surfaces as an unhandledRejection.
 * The returned promise is the original: awaiting / allSettled still sees the rejection.
 */
function background<T>(p: Promise<T>): Promise<T> {
  p.catch(() => {});
  return p;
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
  const startedAt = Date.now();
  let keenableSearches = 0;
  let keenableFetches = 0;
  let timeMachineQueries = 0;
  let claudeInputTokens = 0;
  let claudeOutputTokens = 0;
  const claudeUsageByModel: Record<string, { inputTokens: number; outputTokens: number }> = {};
  let validationFailed = false;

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
      validationFailed = true;
      throw new Error(validation.error ?? "Invalid input: missing anchor.");
    }

    emitAndLog("INIT", "Input validated.", `Subject: ${input.name}`);

    // ── Wave 1: input-only detectors + registries overlap with claim extraction ──
    const ghTarget =
      input.githubUrl?.trim() ||
      (input.anchorUrl && /github\.com/i.test(input.anchorUrl)
        ? input.anchorUrl
        : (input.handle ?? ""));
    const companyQuery = input.companyOrOrg?.trim();

    const githubPromise = inspectGitHubProfile(ghTarget);
    // Background registry receipts — never fatal; collected via allSettled before VERIFY.
    const arxivPromise = background(checkArxivAuthor(input.name, 5, 8000));
    const prhPromise = background(
      companyQuery ? checkFinnishPrhCompany(companyQuery, { timeoutMs: 6000 }) : Promise.resolve(undefined)
    );
    const secPromise = background(
      companyQuery ? checkSecEdgarEntity(companyQuery, { timeoutMs: 6000 }) : Promise.resolve(undefined)
    );

    // ── Detector: Degree inflation ────────────────────────────────────────────
    const degree = detectDegreeInflation(
      [input.bioText, input.pdfText].filter(Boolean).join("\n")
    );
    if (degree.flagged) {
      emitAndLog("VERIFY", "Degree inflation pattern detected", degree.warningDetail);
    }

    // ── Step 2: EXTRACT (overlapped with GitHub detector) ─────────────────────
    emitAndLog("EXTRACT", "Extracting claims and building search plan…");

    const [github, plan] = await Promise.all([githubPromise, extractClaimsAndPlan(input)]);

    // ── Detector: GitHub ──────────────────────────────────────────────────────
    if (github.status === "ok") {
      emitAndLog(
        "INIT",
        `GitHub: @${github.username} (${github.originalReposCount} original / ${github.forkedReposCount} forked)`
      );
    } else {
      emitAndLog("INIT", `GitHub: ${github.status}`, github.note);
    }

    claudeInputTokens += plan.usage?.inputTokens ?? 0;
    claudeOutputTokens += plan.usage?.outputTokens ?? 0;
    mergeUsageByModel(claudeUsageByModel, plan.usage?.byModel);

    emitAndLog(
      "EXTRACT",
      `Extracted ${plan.claims.length} claims, ${plan.searchQueries.length} search queries, ${plan.timeMachineChecks.length} time machine checks.`
    );

    // ── Wave 2: plan-dependent registries (RDAP / npm+PyPI / Wayback / forensics) — background, never fatal ──
    const registryDomain = pickRegistryDomain([
      input.anchorUrl,
      ...plan.timeMachineChecks.map((c) => c.target),
    ]);
    // Founding-year claims only (time machine checks + STARTUP claims) to avoid
    // comparing a domain against unrelated education/work years.
    const claimedStartYear = earliestYear([
      ...plan.timeMachineChecks.map((c) => c.claimedDate),
      ...plan.claims.filter((c) => c.category === "STARTUP").map((c) => c.claimedDate ?? c.text),
    ]);
    const packageCandidates = Array.from(
      new Set(extractProjectTerms(input).map((t) => t.toLowerCase()))
    ).slice(0, 4);

    const domainPromise = background(
      registryDomain
        ? checkDomainRegistrationRdap(registryDomain, claimedStartYear)
        : Promise.resolve(undefined)
    );
    const packagesPromise = background(
      packageCandidates.length > 0
        ? checkPackageRegistries(packageCandidates, input.handle || input.name)
        : Promise.resolve(undefined)
    );
    const waybackPromise = background(
      registryDomain
        ? checkWaybackFirstCapture(registryDomain, { timeoutMs: 6000, claimedStartYear })
        : Promise.resolve(undefined)
    );
    const commitPromise = background(
      github.found && github.username
        ? inspectCommitForensics(github.username)
        : Promise.resolve(undefined)
    );
    const socialPromise = background(inspectBuilderPlatforms(input.name, github.username ?? input.handle));

    // ── Step 4: TIME_MACHINE — runs concurrently with SEARCH + FETCH ──────────
    let timeMachinePromise: Promise<TimeMachineRecord[]>;
    if (plan.timeMachineChecks.length > 0) {
      emitAndLog("TIME_MACHINE", `Running ${plan.timeMachineChecks.length} historical checks…`);

      timeMachinePromise = background(
        withBoundedConcurrency(plan.timeMachineChecks, 2, async (check): Promise<TimeMachineRecord> => {
          emitAndLog(
            "TIME_MACHINE",
            `Checking "${check.target}" as of ${check.asOfIso} for claim ${check.claimId}…`
          );

          const yearMatch = (check.claimedDate || check.asOfIso || "").match(/\b(19\d{2}|20\d{2})\b/);
          const checkStartYear = yearMatch ? parseInt(yearMatch[1], 10) : 2022;

          const audit = await runMultiPointTimeMachineAudit(
            check.target || check.query,
            checkStartYear,
            process.env.KEENABLE_API_KEY ?? "",
            { subjectName: input.name, timeoutMs: 8000 }
          );
          timeMachineQueries += audit.snapshots.filter((s) => !s.error).length;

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

          emitAndLog("TIME_MACHINE", `${check.target}: ${audit.verdict}`, audit.summary);
          return record;
        })
      );
    } else {
      emitAndLog("TIME_MACHINE", "No historical checks required.");
      timeMachinePromise = Promise.resolve([]);
    }

    // ── Step 3: SEARCH ────────────────────────────────────────────────────────
    emitAndLog("SEARCH", `Running ${plan.searchQueries.length} Keenable searches (max 4 concurrent)…`);

    const searchResults: Array<{ query: string; results: SearchResultItem[] }> = [];

    await withBoundedConcurrency(plan.searchQueries, 4, async (sq) => {
      emitAndLog("SEARCH", `Searching: ${sq.query}`);
      keenableSearches++;
      const res = await searchWeb(sq.query, { maxResults: 8 });
      searchResults.push({ query: sq.query, results: res.results });
      emitAndLog("SEARCH", `Got ${res.results.length} results for: ${sq.query}`, res.reason);
    });

    // Two-signal disambiguation: score and partition all search result URLs
    const deterministicSkipped: SkippedSource[] = [];
    const snippetByUrl = new Map<string, string>();
    const linkedUrls: string[] = [];
    const ambiguousUrls: string[] = [];
    const scoredUrlSeen = new Set<string>();

    for (const sr of searchResults) {
      for (const item of sr.results) {
        if (scoredUrlSeen.has(item.url)) continue;
        scoredUrlSeen.add(item.url);
        snippetByUrl.set(item.url, item.snippet ?? "");
        // A LinkedIn profile that does not carry the candidate's name belongs to someone
        // else (e.g. another Benihana chef): never linked, never fetched.
        if (
          isPersonProfileUrl(item.url) &&
          item.url !== input.anchorUrl?.trim() &&
          !containsNamePhrase(input.name, [item.title, urlWords(item.url)])
        ) {
          deterministicSkipped.push({
            url: item.url,
            title: item.title,
            reason: "AMBIGUOUS_NAMESAKE",
            detail: "LinkedIn profile of a different person; never attributed to the candidate.",
          });
          continue;
        }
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

    await withBoundedConcurrency(urlsToFetch, 4, async (url) => {
      emitAndLog("FETCH", `Fetching: ${url}`);
      keenableFetches++;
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

    // ── Collect background work: TIME_MACHINE + registries + forensics ────────
    const timeMachineResults: TimeMachineRecord[] = await timeMachinePromise;
    const [
      domainSettled,
      arxivSettled,
      packagesSettled,
      prhSettled,
      secSettled,
      waybackSettled,
      commitSettled,
      socialSettled,
    ] = await Promise.allSettled([
      domainPromise,
      arxivPromise,
      packagesPromise,
      prhPromise,
      secPromise,
      waybackPromise,
      commitPromise,
      socialPromise,
    ]);

    // ── Registry receipts: collect results ────────────────────────────────────
    const domainResult: DomainRegistrationResult | undefined =
      domainSettled.status === "fulfilled" ? domainSettled.value : undefined;
    const arxivResult: ArxivAuthorResult | undefined =
      arxivSettled.status === "fulfilled" ? arxivSettled.value : undefined;
    const packagesResult: PackageCheck[] | undefined =
      packagesSettled.status === "fulfilled" ? packagesSettled.value : undefined;

    if (domainResult) {
      const age = domainResult.ageYears !== undefined ? `, ${domainResult.ageYears}y old` : "";
      const mismatch = domainResult.backdatedMismatch ? " — BACKDATED MISMATCH" : "";
      emitAndLog(
        "TIME_MACHINE",
        `RDAP ${domainResult.domain}: ${domainResult.status}${age}${mismatch}`,
        domainResult.detail
      );
    } else if (registryDomain) {
      emitAndLog("TIME_MACHINE", `RDAP ${registryDomain}: UNAVAILABLE`, "Registry lookup failed. Not checked; no penalty.");
    }

    if (arxivResult) {
      emitAndLog(
        "SEARCH",
        arxivResult.status === "FOUND"
          ? `arXiv: ${arxivResult.papers.length} paper(s) list "${arxivResult.name}" as author`
          : `arXiv: ${arxivResult.status === "NOT_FOUND" ? "no exact-name papers" : "unavailable"} (neutral)`,
        arxivResult.detail
      );
    } else {
      emitAndLog("SEARCH", "arXiv: unavailable (neutral)", "Lookup failed. Not checked; no penalty.");
    }

    const foundPackages = (packagesResult ?? []).filter((p) => p.status === "FOUND");
    // A package that merely shares a name with a project term ("rust", "engineering")
    // says nothing about the candidate: only packages they maintain are receipts.
    const maintainedPackages = foundPackages.filter((p) => p.candidateIsMaintainer);
    if (maintainedPackages.length > 0) {
      emitAndLog(
        "SEARCH",
        `Package registries: ${maintainedPackages.length} package(s) maintained by the candidate`,
        maintainedPackages.map((p) => `${p.registry}:${p.packageName}`).join(", ")
      );
    } else if (foundPackages.length > 0) {
      emitAndLog(
        "SEARCH",
        "Package registries: no packages maintained by the candidate (neutral)",
        `${foundPackages.length} name-only match(es) by other maintainers ignored.`
      );
    }

    const registryChecks = {
      domain: domainResult,
      arxiv: arxivResult,
      packages: packagesResult,
    };

    // ── Corporate registries + forensics: collect results ────────────────────
    const prhResult: PrhCompanyResult | undefined =
      prhSettled.status === "fulfilled" ? prhSettled.value : undefined;
    const secResult: SecEdgarResult | undefined =
      secSettled.status === "fulfilled" ? secSettled.value : undefined;
    const waybackResult: WaybackResult | undefined =
      waybackSettled.status === "fulfilled" ? waybackSettled.value : undefined;
    const commitResult: CommitForensicsResult | undefined =
      commitSettled.status === "fulfilled" ? commitSettled.value : undefined;
    const socialResult: BuilderPlatformsResult | undefined =
      socialSettled.status === "fulfilled" ? socialSettled.value : undefined;

    if (prhResult?.status === "FOUND" && prhResult.match) {
      emitAndLog(
        "SEARCH",
        `PRH: ${prhResult.match.name} (${prhResult.match.businessId}) registered ${prhResult.match.earliestRegistryDate ?? "?"}`,
        prhResult.note
      );
    }
    if (secResult?.status === "FOUND") {
      // Full-text search also hits other companies' filings that merely mention the name.
      const wanted = normalizeCompanyName(secResult.query);
      const own = secResult.filings.filter((f) => {
        const n = normalizeCompanyName(f.entityName);
        return !!wanted && !!n && (n === wanted || n.startsWith(`${wanted} `) || wanted.startsWith(`${n} `));
      });
      if (own.length > 0) {
        emitAndLog(
          "SEARCH",
          `SEC EDGAR: ${own.length} filing(s) by ${own[0].entityName}`,
          `Earliest ${own[0].fileDate || "?"}. ${secResult.searchUrl}`
        );
      } else {
        emitAndLog(
          "SEARCH",
          `SEC EDGAR: no filings by ${secResult.query} (neutral)`,
          `Only other companies' filings mention the name (${secResult.entities.slice(0, 2).join(", ")}). Most non-US companies never file with the SEC.`
        );
      }
    }
    if (waybackResult?.status === "FOUND" && waybackResult.firstCapture) {
      emitAndLog(
        "TIME_MACHINE",
        `Wayback ${waybackResult.target}: first capture ${waybackResult.firstCapture.date.slice(0, 10)}`,
        waybackResult.note
      );
    }
    if (commitResult && commitResult.status !== "unavailable") {
      emitAndLog(
        "SEARCH",
        `Commit forensics @${commitResult.username}: ${commitResult.commitsChecked} commits, ${commitResult.monthsWithPublicActivity} active months, ${commitResult.externalPullRequests} external PRs`,
        commitResult.signals.map((s) => `${s.code} (${s.assessment})`).join(", ") || undefined
      );
    }
    if (socialResult && socialResult.receipts.length > 0) {
      emitAndLog(
        "SEARCH",
        `Builder platforms: ${socialResult.receipts.length} public receipt(s)`,
        socialResult.platforms.map((p) => `${p.platform}: ${p.status} (${p.count})`).join(", ")
      );
    }

    // ── Deterministic timeline audit ─────────────────────────────────────────
    const anchors = toAnchorDates({
      prh: prhResult ? [prhResult] : [],
      wayback: waybackResult ? [waybackResult] : [],
    });
    if (domainResult?.status === "FOUND" && domainResult.registeredAt) {
      anchors[`rdap:${domainResult.domain}`] = domainResult.registeredAt.slice(0, 10);
    }
    const timelineAudit: TimelineAuditResult = auditTimelineConsistency(
      plan.claims.map((c) => ({ id: c.id, text: c.text, claimedDate: c.claimedDate })),
      anchors
    );
    if (timelineAudit.findings.length > 0) {
      emitAndLog("VERIFY", "Timeline consistency: " + timelineAudit.summary);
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
      registryChecks,
      certInEducationRisk: input.certInEducationRisk,
      forensicsAndCorporate: {
        prh: prhResult,
        sec: secResult,
        wayback: waybackResult,
        timelineAudit,
        commitForensics: commitResult,
        builderPlatforms: socialResult,
      },
    });
    claudeInputTokens += dossier.usage?.inputTokens ?? 0;
    claudeOutputTokens += dossier.usage?.outputTokens ?? 0;
    mergeUsageByModel(claudeUsageByModel, dossier.usage?.byModel);

    // An unparseable evaluation is an outage, not an empty dossier: let the catch
    // below serve the cached snapshot for demo presets instead of "0 claims".
    if (dossier.claims.length === 0 && dossier.summary.headline === "Evaluation failed") {
      throw new Error("EVALUATION_UNPARSEABLE: Claude dossier response could not be parsed (likely truncated).");
    }

    // The evaluator sometimes invents a category (e.g. "PUBLICATION"); every
    // label map in the UI is keyed by the 7 known ones, so store OTHER instead.
    dossier.claims = dossier.claims.map((c) =>
      KNOWN_CATEGORIES.has(c.category) ? c : { ...c, category: "OTHER" as const }
    );

    // ── Deterministic registry / LinkedIn warnings ────────────────────────────
    const registryWarnings: IdentityWarning[] = [];
    const certRisk = input.certInEducationRisk;
    if (certRisk?.flagged) {
      emitAndLog(
        "VERIFY",
        `LinkedIn: ${certRisk.items.length} certificate(s) listed under Education`,
        certRisk.items.map((i) => `${i.school}${i.degree ? ` — ${i.degree}` : ""}`).join("; ")
      );
      for (const item of certRisk.items) {
        registryWarnings.push({
          type: "DEGREE_INFLATION",
          severity: "HIGH",
          title: `Certificate listed as education: ${item.school}`,
          detail: `${item.degree ? `"${item.degree}" — ` : ""}${item.reason}`,
        });
      }
    }
    if (domainResult?.backdatedMismatch) {
      registryWarnings.push({
        type: "ACCOUNT_AGE_MISMATCH",
        severity: "HIGH",
        title: `${domainResult.domain} registered after the claimed start year`,
        detail: `RDAP registration ${domainResult.registeredAt?.slice(0, 10) ?? "?"} vs claimed start ${domainResult.claimedStartYear ?? "?"}. Source: ${domainResult.source}`,
      });
    }
    for (const f of timelineAudit.findings) {
      if (f.severity !== "HIGH") continue;
      registryWarnings.push({
        type: "ACCOUNT_AGE_MISMATCH",
        severity: "HIGH",
        title: f.title,
        detail: f.detail,
      });
    }

    // Namesake guard: the evaluator saw every search result, including pages the
    // two-signal partition rejected. Receipts about someone else who shares the
    // candidate's name are removed, never used as evidence either way.
    const guard = applyNamesakeGuard(input, dossier.claims, [
      ...ambiguousUrls,
      ...deterministicSkipped.map((s) => s.url),
    ]);
    if (guard.removedCount > 0) {
      emitAndLog(
        "VERIFY",
        `Namesake guard: ${guard.removedCount} receipt(s) about other people sharing the candidate's name removed` +
          (guard.neutralizedClaims ? `, ${guard.neutralizedClaims} claim(s) left neutral.` : ".")
      );
    }

    // Merge deterministic skipped sources (deduplicate by url)
    const skippedByUrl = new Map<string, SkippedSource>();
    for (const s of dossier.skippedSources) skippedByUrl.set(s.url, s);
    for (const s of [...deterministicSkipped, ...guard.moved]) {
      if (!skippedByUrl.has(s.url)) skippedByUrl.set(s.url, s);
    }
    // Third-party privacy: drop unrelated search noise, withhold other people's names.
    const privacy = applyThirdPartyPrivacy(
      input,
      { claims: guard.claims, skippedSources: Array.from(skippedByUrl.values()), summary: dossier.summary },
      snippetByUrl
    );
    const mergedSkippedSources = privacy.skippedSources;
    if (privacy.summary.unrelatedResultsFiltered || privacy.withheldNames.length) {
      emitAndLog(
        "VERIFY",
        `Privacy: ${privacy.summary.unrelatedResultsFiltered ?? 0} unrelated search results dropped, ` +
          `${privacy.withheldNames.length} third-party name(s) withheld.`
      );
    }

    // Merge identity warnings (deduplicate by type+title)
    const detectorWarnings = toIdentityWarnings({ github, degree, linkGraph });
    const warningSeen = new Set(dossier.identityWarnings.map((w) => `${w.type}|${w.title}`));
    const mergedIdentityWarnings = [...dossier.identityWarnings];
    for (const w of [...syndicationWarnings, ...twoActiveLivesWarnings, ...detectorWarnings, ...registryWarnings]) {
      const key = `${w.type}|${w.title}`;
      if (!warningSeen.has(key)) {
        warningSeen.add(key);
        mergedIdentityWarnings.push(w);
      }
    }

    const paidAuthorityDetected =
      dossier.paidAuthorityDetected || syndicationWarnings.length > 0 || linkGraph.paidPrRisk;

    // Counts follow the final claims (the namesake guard can move a claim to neutral).
    const mergedSummary = {
      ...privacy.summary,
      totalClaims: privacy.claims.length,
      verifiedCount: privacy.claims.filter((c) => c.bucket === "VERIFIED").length,
      privateUnverifiableCount: privacy.claims.filter((c) => c.bucket === "PRIVATE_UNVERIFIABLE").length,
      contradictedCount: privacy.claims.filter((c) => c.bucket === "CONTRADICTED").length,
      namesakeSkippedCount: mergedSkippedSources.filter((s) => s.reason === "AMBIGUOUS_NAMESAKE").length,
      loginGatedSkippedCount: mergedSkippedSources.filter((s) => s.reason === "LOGIN_GATED").length,
      paidAuthorityCount: dossier.claims.filter((c) => c.paidAuthorityFlag).length,
    };

    const telemetry = computeScanTelemetry({
      keenableSearches,
      keenableFetches,
      timeMachineQueries,
      claudeInputTokens,
      claudeOutputTokens,
      claudeUsageByModel,
      durationMs: Date.now() - startedAt,
      sourcesChecked:
        fetchedPages.length +
        (domainResult ? 1 : 0) +
        (arxivResult ? 1 : 0) +
        (packagesResult?.length ?? 0) +
        (prhResult ? 1 : 0) +
        (secResult ? 1 : 0) +
        (waybackResult ? 1 : 0) +
        (commitResult ? 1 : 0) +
        (socialResult?.platforms.filter((p) => p.status !== "skipped").length ?? 0),
    });

    const finalReport = updateReport(reportId, {
      status: "COMPLETED",
      claims: privacy.claims.map((c) => ({
        ...c,
        interviewQuestions: c.interviewQuestions.filter((q) => !isUnlawfulInterviewQuestion(q)),
      })),
      skippedSources: mergedSkippedSources,
      identityWarnings: mergedIdentityWarnings,
      paidAuthorityDetected,
      summary: mergedSummary,
      streamLog,
      telemetry,
    });

    emitAndLog(
      "DONE",
      `Verification complete. ${mergedSummary.totalClaims} claims evaluated.`,
      `Verified: ${mergedSummary.verifiedCount}, Unverifiable: ${mergedSummary.privateUnverifiableCount}, Contradicted: ${mergedSummary.contradictedCount}`
    );

    return finalReport!;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const errName = err instanceof Error ? err.name : "";

    // ── Hard-outage demo fallback (never on validation failure) ───────────────
    if (!validationFailed && HARD_OUTAGE_PATTERN.test(`${errName} ${message}`)) {
      const inputName = normalizePresetName(input.name);
      const inputHandle = normalizeHandle(input.handle);
      const preset = DEMO_PRESETS.find(
        (p) =>
          (inputName && normalizePresetName(p.name) === inputName) ||
          (inputHandle && normalizeHandle(p.handle) === inputHandle)
      );
      if (preset) {
        const fallback = getFallbackReport(preset.id, { unlocked: false });
        if (fallback) {
          const doneEvent = makeEvent("DONE", "Live API unavailable — loaded CACHED DEMO SNAPSHOT", message);
          fallback.id = reportId;
          fallback.input = { ...fallback.input, ...input };
          fallback.streamLog = [...streamLog, doneEvent];
          putReport(fallback);
          emit(doneEvent);
          return fallback;
        }
      }
    }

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
