// Keenable Time Machine: multi-point audit of a dated claim.
//
// API (tested 2026-12-03; see KEENABLE_API_CONTRACT.md):
//   POST https://api.keenable.ai/v1/time-machine/search  { query, as_of, max_results, snippet_max_length }
//   POST https://api.keenable.ai/v1/time-machine/fetch   { urls: [url], as_of, content: { max_chars } }
//   Header: X-API-Key. `as_of` is RFC 3339 UTC ("...Z").
//   When Time Machine is not enabled for the org: 403 { code: "time_machine_not_enabled" }.
//
// Important semantics: "not captured" means Keenable has no stored copy from then,
// NOT that the page or project did not exist. A missing capture is therefore
// reported as BACKDATED_OR_MISSING (a prompt for a human to ask), never as proof.

const BASE_URL = (process.env.KEENABLE_BASE_URL || "https://api.keenable.ai").replace(/\/+$/, "");
const TIMEOUT_MS = 12_000;

export type TimeMachineVerdict =
  | "CONSISTENT"
  | "BACKDATED_OR_MISSING"
  | "RETROACTIVELY_REWRITTEN"
  | "UNAVAILABLE";

export interface TimeMachineSnapshot {
  asOfIso: string;
  foundInIndex: boolean;
  title?: string;
  snippet?: string;
  url?: string;
  acquiredAt?: string;
  /** Set when this probe could not run (403, timeout, network, HTTP error). */
  error?: string;
  /** "published_before" when the probe used Keenable search with a date filter instead of Time Machine. */
  via?: "time_machine" | "published_before";
}

export interface TimeMachineAuditResult {
  target: string;
  claimedStartYear: number;
  snapshots: TimeMachineSnapshot[];
  verdict: TimeMachineVerdict;
  summary: string;
}

export interface TimeMachineAuditOptions {
  /** Injected for tests. Defaults to global fetch. */
  fetchImpl?: typeof fetch;
  /** Injected for tests. Defaults to the current time. */
  now?: Date;
  timeoutMs?: number;
  /** The candidate's name. Dated-search hits that do not name them are ignored (see isRelevantHit). */
  subjectName?: string;
}

/** RFC 3339 UTC without milliseconds, e.g. 2024-12-31T23:59:59Z */
export function toRfc3339Z(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** The three probe moments: end of claimed year, end of the year after, and now (never in the future). */
export function buildProbeTimestamps(claimedStartYear: number, now: Date = new Date()): string[] {
  const nowIso = toRfc3339Z(now);
  const endOf = (year: number) => {
    const d = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
    return d.getTime() > now.getTime() ? nowIso : toRfc3339Z(d);
  };
  return [endOf(claimedStartYear), endOf(claimedStartYear + 1), nowIso];
}

function isUrl(target: string): boolean {
  return /^https?:\/\//i.test(target.trim());
}

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2)
  );
}

/** Lowercase host + path, without protocol, "www." or trailing slash. */
function normalizePageUrl(raw: string): string | undefined {
  try {
    const u = new URL(raw.trim());
    return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return undefined;
  }
}

/**
 * A dated search hit only counts if it is about the target, not merely on the same site.
 * - URL with a path: the hit is that page (or under it), or mentions every word of the path,
 *   so "linkedin.com/in/mitchell-hara-…" cannot confirm "linkedin.com/in/mitchellh",
 *   while a commit "from mitchellh/…" in ghostty-org/ghostty still confirms github.com/mitchellh/ghostty.
 * - Anything else (free text, bare domain): the hit must name the candidate, so an unrelated
 *   "TikTok – Crunchbase Company Profile" cannot confirm a founding date.
 * Stricter is safe here: a rejected hit makes the audit UNAVAILABLE (neutral), never a red flag.
 */
export function isRelevantHit(
  target: string,
  hit: { url?: string; title?: string; snippet?: string },
  subjectName?: string
): boolean {
  const have = tokens(`${hit.title ?? ""} ${hit.snippet ?? ""} ${hit.url ?? ""}`);
  if (isUrl(target)) {
    const want = normalizePageUrl(target);
    const got = hit.url ? normalizePageUrl(hit.url) : undefined;
    if (want && got && (got === want || got.startsWith(`${want}/`))) return true;
    let pathWords: string[] = [];
    try {
      pathWords = Array.from(tokens(new URL(target.trim()).pathname));
    } catch {
      // unparseable URL: fall through to the name rule
    }
    if (pathWords.length > 0) return pathWords.every((w) => have.has(w));
  }
  const nameWords = Array.from(tokens((subjectName ?? "").replace(/\(fictional\)/gi, " ")));
  // No name given (old callers/tests): keep the previous behaviour.
  return nameWords.length === 0 || nameWords.every((w) => have.has(w));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  let inter = 0;
  a.forEach((t) => {
    if (b.has(t)) inter++;
  });
  return inter / (a.size + b.size - inter);
}

type ProbeOutcome =
  | { kind: "ok"; snapshot: TimeMachineSnapshot }
  | { kind: "error"; snapshot: TimeMachineSnapshot; notEnabled: boolean };

async function probe(
  target: string,
  asOfIso: string,
  apiKey: string,
  fetchImpl: typeof fetch,
  timeoutMs: number
): Promise<ProbeOutcome> {
  const urlMode = isUrl(target);
  const endpoint = urlMode ? "/v1/time-machine/fetch" : "/v1/time-machine/search";
  const body = urlMode
    ? { urls: [target.trim()], as_of: asOfIso, content: { max_chars: 600 } }
    : { query: target, as_of: asOfIso, max_results: 3, snippet_max_length: 300 };

  try {
    const res = await fetchImpl(`${BASE_URL}${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      let code = "";
      try {
        const err = (await res.json()) as Record<string, unknown>;
        code = typeof err.code === "string" ? err.code : "";
      } catch {
        // body was not JSON
      }
      const notEnabled = res.status === 403 && code === "time_machine_not_enabled";
      return {
        kind: "error",
        notEnabled,
        snapshot: {
          asOfIso,
          foundInIndex: false,
          error: notEnabled ? "TIME_MACHINE_NOT_ENABLED" : `HTTP_${res.status}${code ? `_${code}` : ""}`,
        },
      };
    }

    const payload = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const first = Array.isArray(payload.results) ? payload.results[0] : undefined;
    const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

    if (urlMode) {
      const found = !!first && first.status === "ok";
      return {
        kind: "ok",
        snapshot: {
          asOfIso,
          foundInIndex: found,
          url: str(first?.url) ?? target,
          title: found ? str(first?.title) : undefined,
          snippet: found ? str(first?.content)?.slice(0, 300) : undefined,
          acquiredAt: found ? str(first?.acquired_at) : undefined,
        },
      };
    }

    return {
      kind: "ok",
      snapshot: {
        asOfIso,
        foundInIndex: !!first,
        url: str(first?.url),
        title: str(first?.title),
        snippet: str(first?.snippet)?.slice(0, 300),
        acquiredAt: str(first?.acquired_at),
      },
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return {
      kind: "error",
      notEnabled: false,
      snapshot: {
        asOfIso,
        foundInIndex: false,
        error: name === "TimeoutError" || name === "AbortError" ? "TIMEOUT" : "NETWORK_ERROR",
      },
    };
  }
}

/**
 * Fallback when Time Machine is not enabled on the key: Keenable /v1/search with a
 * published_before filter. It answers "was this mentioned publicly before date X?"
 * using each result's own publication date. A URL target is searched by its host
 * and path words, restricted to that site.
 */
async function probePublishedBefore(
  target: string,
  asOfIso: string,
  apiKey: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  subjectName?: string
): Promise<ProbeOutcome> {
  let query = target;
  let site: string | undefined;
  if (isUrl(target)) {
    try {
      const u = new URL(target.trim());
      site = u.hostname.replace(/^www\./, "");
      const words = u.pathname.split(/[^A-Za-z0-9]+/).filter((w) => w.length > 2).join(" ");
      query = words || site;
    } catch {
      // keep raw target as the query
    }
  }
  try {
    const res = await fetchImpl(`${BASE_URL}/v1/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
      body: JSON.stringify({
        query,
        published_before: asOfIso.slice(0, 10),
        max_results: 5,
        snippet_max_length: 300,
        ...(site ? { site } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      return {
        kind: "error",
        notEnabled: false,
        snapshot: { asOfIso, foundInIndex: false, error: `SEARCH_HTTP_${res.status}`, via: "published_before" },
      };
    }
    const payload = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
    const results = Array.isArray(payload.results) ? payload.results : [];
    // Keep only results whose own date really is before the probe point.
    const cutoff = Date.parse(asOfIso);
    const dated = results.filter((r) => {
      const d = Date.parse(str(r.published_at) ?? str(r.published) ?? "");
      if (!Number.isFinite(d) || d > cutoff) return false;
      // Same site is not enough: the hit must be about this page / this person.
      if (!isRelevantHit(target, { url: str(r.url), title: str(r.title), snippet: str(r.snippet) }, subjectName)) return false;
      // Free-text targets: the result must mention most of the query's words,
      // so a generic company page cannot "confirm" an individual's claim.
      if (!site) {
        const want = Array.from(tokens(query)).filter((t) => t.length > 3);
        if (want.length > 0) {
          const have = tokens(`${str(r.title) ?? ""} ${str(r.snippet) ?? ""} ${str(r.url) ?? ""}`);
          const hits = want.filter((t) => have.has(t)).length;
          if (hits / want.length < 0.67) return false;
        }
      }
      return true;
    });
    dated.sort((a, b) => Date.parse(String(a.published_at ?? a.published)) - Date.parse(String(b.published_at ?? b.published)));
    const first = dated[0];
    return {
      kind: "ok",
      snapshot: {
        asOfIso,
        foundInIndex: !!first,
        url: str(first?.url),
        title: str(first?.title),
        snippet: str(first?.snippet)?.slice(0, 300),
        acquiredAt: str(first?.published_at) ?? str(first?.published),
        via: "published_before",
      },
    };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    return {
      kind: "error",
      notEnabled: false,
      snapshot: {
        asOfIso,
        foundInIndex: false,
        error: name === "TimeoutError" || name === "AbortError" ? "TIMEOUT" : "NETWORK_ERROR",
        via: "published_before",
      },
    };
  }
}

async function runPublishedBeforeAudit(
  target: string,
  claimedStartYear: number,
  probes: string[],
  apiKey: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
  subjectName?: string
): Promise<TimeMachineAuditResult> {
  // Only the claimed year and the year after matter for "evidence existed back then".
  const early = probes.slice(0, 2);
  const outcomes = await Promise.all(early.map((p) => probePublishedBefore(target, p, apiKey, fetchImpl, timeoutMs, subjectName)));
  const snapshots = outcomes.map((o) => o.snapshot);
  const found = snapshots.find((s) => s.foundInIndex);
  if (found) {
    return {
      target,
      claimedStartYear,
      snapshots,
      verdict: "CONSISTENT",
      summary:
        `Keenable search (published before ${found.asOfIso.slice(0, 10)}) found a dated mention: ` +
        `"${found.title ?? found.url ?? "untitled"}"${found.acquiredAt ? `, published ${found.acquiredAt.slice(0, 10)}` : ""}. ` +
        `Consistent with the claimed start in ${claimedStartYear}.`,
    };
  }
  const allFailed = outcomes.every((o) => o.kind === "error");
  return {
    target,
    claimedStartYear,
    snapshots,
    verdict: "UNAVAILABLE",
    summary: allFailed
      ? "Historical check failed (Time Machine not enabled, dated search unavailable). Not checked; no penalty applied."
      : `No dated public mention before the end of ${claimedStartYear + 1} found via Keenable search. ` +
        `Absence of evidence is not evidence: not penalised; ask the candidate for early proof.`,
  };
}

export async function runMultiPointTimeMachineAudit(
  targetUrlOrQuery: string,
  claimedStartYear: number,
  apiKey: string,
  options: TimeMachineAuditOptions = {}
): Promise<TimeMachineAuditResult> {
  const target = targetUrlOrQuery.trim();
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? new Date();
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const probes = buildProbeTimestamps(claimedStartYear, now);

  if (!apiKey) {
    return {
      target,
      claimedStartYear,
      snapshots: probes.map((asOfIso) => ({ asOfIso, foundInIndex: false, error: "KEENABLE_API_KEY_MISSING" })),
      verdict: "UNAVAILABLE",
      summary: "Time Machine audit skipped: no Keenable API key.",
    };
  }

  const outcomes: ProbeOutcome[] = [];
  for (const asOfIso of probes) {
    const outcome = await probe(target, asOfIso, apiKey, fetchImpl, timeoutMs);
    outcomes.push(outcome);
    // Time Machine off on this key (403): use dated Keenable search instead.
    if (outcome.kind === "error" && (outcome.notEnabled || outcome.snapshot.error?.startsWith("HTTP_403"))) {
      return runPublishedBeforeAudit(target, claimedStartYear, probes, apiKey, fetchImpl, timeoutMs, options.subjectName);
    }
    // Stop early if the feature is off: the other probes would fail the same way.
    if (outcome.kind === "error" && outcome.notEnabled) {
      for (const rest of probes.slice(outcomes.length)) {
        outcomes.push({ kind: "error", notEnabled: true, snapshot: { asOfIso: rest, foundInIndex: false, error: "TIME_MACHINE_NOT_ENABLED" } });
      }
      break;
    }
  }

  const snapshots = outcomes.map((o) => o.snapshot);
  const [claimed, nextYear, today] = snapshots;
  const okCount = outcomes.filter((o) => o.kind === "ok").length;

  if (outcomes.some((o) => o.kind === "error" && o.notEnabled)) {
    return {
      target,
      claimedStartYear,
      snapshots,
      verdict: "UNAVAILABLE",
      summary: "Time Machine is not enabled on this Keenable key (403). Timeline not checked; no penalty applied.",
    };
  }

  // The early probes decide the verdict; without them we cannot say anything.
  if (claimed.error && nextYear.error) {
    return {
      target,
      claimedStartYear,
      snapshots,
      verdict: "UNAVAILABLE",
      summary: `Time Machine probes failed (${claimed.error}). Timeline not checked; no penalty applied.`,
    };
  }

  const earliestFound = [claimed, nextYear].find((s) => s.foundInIndex);

  if (earliestFound) {
    // For a URL target, compare the earliest copy with today's copy.
    if (isUrl(target) && today.foundInIndex && !today.error) {
      const before = tokens(`${earliestFound.title ?? ""} ${earliestFound.snippet ?? ""}`);
      const after = tokens(`${today.title ?? ""} ${today.snippet ?? ""}`);
      const similarity = jaccard(before, after);
      if (before.size >= 5 && after.size >= 5 && similarity < 0.15) {
        return {
          target,
          claimedStartYear,
          snapshots,
          verdict: "RETROACTIVELY_REWRITTEN",
          summary:
            `A copy existed by ${earliestFound.asOfIso.slice(0, 10)}, but today's page shares only ` +
            `${Math.round(similarity * 100)}% of its wording ("${earliestFound.title ?? "untitled"}" → ` +
            `"${today.title ?? "untitled"}"). Ask what the page originally described.`,
        };
      }
    }
    return {
      target,
      claimedStartYear,
      snapshots,
      verdict: "CONSISTENT",
      summary: `Keenable has a copy from ${earliestFound.acquiredAt?.slice(0, 10) ?? earliestFound.asOfIso.slice(0, 10)}, consistent with the claimed start in ${claimedStartYear}.`,
    };
  }

  if (today.foundInIndex) {
    return {
      target,
      claimedStartYear,
      snapshots,
      verdict: "BACKDATED_OR_MISSING",
      summary:
        `No copy captured by the end of ${claimedStartYear + 1}, but one exists today` +
        `${today.acquiredAt ? ` (captured ${today.acquiredAt.slice(0, 10)})` : ""}. ` +
        `The claimed ${claimedStartYear} start could be backdated, or Keenable simply missed it: ask for early evidence.`,
    };
  }

  return {
    target,
    claimedStartYear,
    snapshots,
    verdict: okCount > 0 ? "BACKDATED_OR_MISSING" : "UNAVAILABLE",
    summary:
      okCount > 0
        ? `Keenable has no captured copy at any probe point (${claimedStartYear}, ${claimedStartYear + 1}, today). No evidence either way: ask the candidate for early proof.`
        : "Time Machine probes failed. Timeline not checked; no penalty applied.",
  };
}
