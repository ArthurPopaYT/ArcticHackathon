import { randomUUID } from "crypto";
import type { ScanInput, ScanReport, StreamEvent, StreamStage } from "@/types/dossier";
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
  timeMachineSearch,
  fetchPage,
  detectPaidPrSignals,
  type SearchResultItem,
} from "./keenable";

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

    // ── Step 4: TIME_MACHINE ──────────────────────────────────────────────────
    const timeMachineResults: TimeMachineRecord[] = [];

    if (plan.timeMachineChecks.length > 0) {
      emitAndLog("TIME_MACHINE", `Running ${plan.timeMachineChecks.length} historical checks…`);

      for (const check of plan.timeMachineChecks) {
        emitAndLog(
          "TIME_MACHINE",
          `Checking "${check.target}" as of ${check.asOfIso} for claim ${check.claimId}…`
        );
        const res = await timeMachineSearch(check.query, check.asOfIso, 5);

        const record: TimeMachineRecord = {
          claimId: check.claimId,
          target: check.target,
          claimedDate: check.claimedDate,
          asOfIso: check.asOfIso,
          ok: res.ok,
          enabled: res.enabled,
          reason: res.reason,
          results: res.results,
        };
        timeMachineResults.push(record);

        if (!res.ok && res.enabled === false) {
          emitAndLog(
            "TIME_MACHINE",
            `Time Machine not enabled — skipping historical check for claim ${check.claimId}.`,
            res.reason
          );
        } else if (!res.ok) {
          emitAndLog(
            "TIME_MACHINE",
            `Time Machine check failed for claim ${check.claimId}.`,
            res.reason
          );
        } else {
          emitAndLog(
            "TIME_MACHINE",
            `Time Machine returned ${res.results.length} results for claim ${check.claimId}.`
          );
        }
      }
    } else {
      emitAndLog("TIME_MACHINE", "No historical checks required.");
    }

    // ── Step 5: FETCH ─────────────────────────────────────────────────────────
    // Collect candidate URLs from search results + anchor URL
    const urlSet = new Set<string>();
    if (input.anchorUrl?.trim()) urlSet.add(input.anchorUrl.trim());

    for (const sr of searchResults) {
      for (const item of sr.results) {
        if (urlSet.size >= 8) break;
        urlSet.add(item.url);
      }
      if (urlSet.size >= 8) break;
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

    // ── Step 6: VERIFY ────────────────────────────────────────────────────────
    emitAndLog("VERIFY", "Evaluating evidence and building dossier…");

    const dossier = await evaluateEvidenceAndBuildDossier({
      input,
      claims: plan.claims,
      searchResults,
      fetchedPages,
      timeMachineResults,
    });

    const finalReport = updateReport(reportId, {
      status: "COMPLETED",
      claims: dossier.claims,
      skippedSources: dossier.skippedSources,
      identityWarnings: dossier.identityWarnings,
      paidAuthorityDetected: dossier.paidAuthorityDetected,
      summary: dossier.summary,
      streamLog,
    });

    emitAndLog(
      "DONE",
      `Verification complete. ${dossier.summary.totalClaims} claims evaluated.`,
      `Verified: ${dossier.summary.verifiedCount}, Unverifiable: ${dossier.summary.privateUnverifiableCount}, Contradicted: ${dossier.summary.contradictedCount}`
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
