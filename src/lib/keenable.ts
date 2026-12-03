const BASE_URL = (process.env.KEENABLE_BASE_URL || "https://api.keenable.ai").replace(/\/+$/, "");

export interface SearchResultItem {
  url: string;
  title: string;
  snippet: string;
  publishedAt?: string;
  capturedAt?: string;
}

export interface SearchResponse {
  ok: boolean;
  reason?: string;
  results: SearchResultItem[];
}

export interface TimeMachineResponse {
  ok: boolean;
  enabled?: boolean;
  reason?: string;
  results: SearchResultItem[];
}

export interface FetchResponse {
  ok: boolean;
  loginGated: boolean;
  url: string;
  title: string;
  content: string;
  statusCode?: number;
  reason?: string;
}

function getApiKey(): string | null {
  return process.env.KEENABLE_API_KEY ?? null;
}

function keenableHeaders(apiKey: string): HeadersInit {
  return {
    "Content-Type": "application/json",
    "X-API-Key": apiKey,
    Authorization: "Bearer " + apiKey,
  };
}

function omitUndefined(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

// Fix 3: LinkedIn helper
function isLinkedInUrl(rawUrl: string): boolean {
  try {
    return /(^|\.)linkedin\.com$/i.test(new URL(rawUrl).hostname);
  } catch {
    return /(^|\.)linkedin\.com/i.test(rawUrl);
  }
}

export function normalizeSearchResults(payload: unknown): SearchResultItem[] {
  if (!payload || typeof payload !== "object") return [];

  if (Array.isArray(payload)) {
    return payload.map(normalizeItem).filter(Boolean) as SearchResultItem[];
  }

  const p = payload as Record<string, unknown>;
  const raw =
    Array.isArray(p.results) ? p.results :
    Array.isArray(p.items) ? p.items :
    Array.isArray(p.data) ? p.data :
    [];

  return raw.map(normalizeItem).filter(Boolean) as SearchResultItem[];
}

function normalizeItem(item: unknown): SearchResultItem | null {
  if (!item || typeof item !== "object") return null;
  const i = item as Record<string, unknown>;
  const url = typeof i.url === "string" ? i.url : "";
  if (!url) return null;
  return {
    url,
    title: typeof i.title === "string" ? i.title : "",
    snippet: typeof i.snippet === "string" ? i.snippet :
             typeof i.description === "string" ? i.description : "",
    publishedAt: typeof i.publishedAt === "string" ? i.publishedAt :
                 typeof i.published_at === "string" ? i.published_at : undefined,
    capturedAt: typeof i.capturedAt === "string" ? i.capturedAt :
                typeof i.captured_at === "string" ? i.captured_at : undefined,
  };
}

function normalizeRfc3339(iso: string): string {
  const trimmed = iso.trim();
  // YYYY-MM-DD only
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed + "T00:00:00Z";
  // Has T separator but no timezone
  if (/T/.test(trimmed) && !/[Z+\-]\d*$/.test(trimmed.replace(/^.*T/, ""))) {
    return trimmed + "Z";
  }
  return trimmed;
}

function isLoginWall(title: string, content: string, statusCode?: number): boolean {
  if (statusCode === 401 || statusCode === 403) return true;
  const haystack = (title + " " + content).toLowerCase();
  const patterns = [
    "sign in to view",
    "join linkedin",
    "log in to x",
    "authwall",
    "sign in | linkedin",
    "create an account to continue",
    "login to continue",
  ];
  return patterns.some((p) => haystack.includes(p));
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();
}

// Keenable rate-limits bursts (HTTP 429). Retry briefly with backoff, honouring
// Retry-After (capped), so one busy minute doesn't empty a live scan.
const RETRY_STATUSES = new Set([429, 503]);

async function keenableFetchWithRetry(url: string, makeInit: () => RequestInit, retries = 2): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, makeInit());
    if (!RETRY_STATUSES.has(res.status) || attempt >= retries) return res;
    const retryAfter = Number(res.headers.get("retry-after"));
    const waitMs =
      Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 4000)
        : 800 * 2 ** attempt + Math.random() * 400;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
}

export async function searchWeb(
  query: string,
  opts?: {
    maxResults?: number;
    site?: string;
    publishedAfter?: string;
    queryTime?: string;
  }
): Promise<SearchResponse> {
  const apiKey = getApiKey();
  if (!apiKey) return { ok: false, reason: "KEENABLE_API_KEY_MISSING", results: [] };

  const body = omitUndefined({
    query,
    max_results: opts?.maxResults ?? 8,
    site: opts?.site,
    published_after: opts?.publishedAfter,
    query_time: opts?.queryTime,
  });

  try {
    const res = await keenableFetchWithRetry(`${BASE_URL}/v1/search`, () => ({
      method: "POST",
      headers: keenableHeaders(apiKey),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    }));
    if (!res.ok) {
      return { ok: false, reason: `HTTP_${res.status}`, results: [] };
    }
    const payload = await res.json();
    return { ok: true, results: normalizeSearchResults(payload) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: msg, results: [] };
  }
}

export async function timeMachineSearch(
  query: string,
  asOfIso: string,
  maxResults = 5
): Promise<TimeMachineResponse> {
  const apiKey = getApiKey();
  if (!apiKey) return { ok: false, reason: "KEENABLE_API_KEY_MISSING", results: [] };

  const normalizedIso = normalizeRfc3339(asOfIso);

  try {
    const res = await fetch(`${BASE_URL}/v1/time-machine/search`, {
      method: "POST",
      headers: keenableHeaders(apiKey),
      body: JSON.stringify({ query, as_of: normalizedIso, max_results: maxResults }),
      signal: AbortSignal.timeout(15000),
    });

    // Fix 4: inspect body.code, body.reason, and body.error
    if (res.status === 403) {
      let body: unknown;
      try { body = await res.json(); } catch { body = {}; }
      const b = typeof body === "object" && body !== null ? body as Record<string, unknown> : {};
      if (typeof b.code === "string" && b.code === "time_machine_not_enabled") {
        return { ok: false, enabled: false, reason: "TIME_MACHINE_NOT_ENABLED", results: [] };
      }
      const reasonStr = [b.code, b.reason, b.error]
        .map(v => (typeof v === "string" ? v : ""))
        .join(" ")
        .toLowerCase();
      if (
        reasonStr.includes("time_machine") ||
        reasonStr.includes("not_enabled") ||
        reasonStr.includes("feature not enabled") ||
        reasonStr.includes("disabled")
      ) {
        return { ok: false, enabled: false, reason: "TIME_MACHINE_NOT_ENABLED", results: [] };
      }
      return { ok: false, reason: `HTTP_403`, results: [] };
    }

    if (res.status === 404 || res.status === 405) {
      const fallback = await searchWeb(query, { maxResults, queryTime: normalizedIso });
      return { ok: fallback.ok, results: fallback.results, reason: fallback.reason };
    }

    if (!res.ok) {
      return { ok: false, reason: `HTTP_${res.status}`, results: [] };
    }

    const payload = await res.json();
    return { ok: true, enabled: true, results: normalizeSearchResults(payload) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, reason: msg, results: [] };
  }
}

export async function fetchPage(url: string): Promise<FetchResponse> {
  const apiKey = getApiKey();

  if (!apiKey) {
    return { ok: false, loginGated: false, url, title: "", content: "", reason: "KEENABLE_API_KEY_MISSING" };
  }

  // LinkedIn is always authwalled: skip before spending a network round-trip on it.
  if (isLinkedInUrl(url)) {
    return { ok: true, loginGated: true, url, title: "", content: "", statusCode: 403, reason: "LINKEDIN_AUTHWALL_SKIPPED" };
  }

  // Try Keenable /v1/fetch first
  try {
    const res = await keenableFetchWithRetry(`${BASE_URL}/v1/fetch`, () => ({
      method: "POST",
      headers: keenableHeaders(apiKey),
      // Fix 1: send urls array
      body: JSON.stringify({ urls: [url] }),
      signal: AbortSignal.timeout(9000),
    }));

    if (res.ok) {
      const payload = await res.json() as Record<string, unknown>;
      // Fix 1: parse from results[0] or top-level
      const first = Array.isArray(payload.results)
        ? (payload.results[0] as Record<string, unknown> | undefined)
        : payload;

      // Fix 1: extract title and content with markdown/text fallbacks
      const title = typeof first?.title === "string" ? first.title : "";
      const content =
        typeof first?.content === "string" ? first.content :
        typeof first?.markdown === "string" ? first.markdown :
        typeof first?.text === "string" ? first.text : "";
      const statusCode =
        typeof first?.statusCode === "number" ? first.statusCode :
        typeof first?.status_code === "number" ? first.status_code : undefined;

      // Fix 2: HTTP 200 with results[0].error (login-gated / paywalled)
      if (first?.error) {
        const errObj =
          typeof first.error === "object" && first.error !== null
            ? (first.error as Record<string, unknown>)
            : {};
        const errCode = typeof errObj.code === "string" ? errObj.code : undefined;
        const errMsg = typeof errObj.message === "string" ? errObj.message : String(first.error);

        if (
          errCode === "target_paywalled" ||
          /paywall|login|auth/i.test(String(errCode ?? "") + " " + String(errMsg ?? ""))
        ) {
          return {
            ok: true,
            loginGated: true,
            url,
            title: typeof first?.title === "string" ? first.title : "",
            content: "",
            statusCode: 403,
            reason: errCode ?? "target_paywalled",
          };
        }

        if (isLinkedInUrl(url)) {
          return { ok: true, loginGated: true, url, title: "", content: "", reason: "LINKEDIN_AUTHWALL_SKIPPED" };
        }
        return { ok: false, loginGated: false, url, title: "", content: "", reason: String(errCode || errMsg || "FETCH_ERROR") };
      }

      if (isLoginWall(title, content, statusCode)) {
        return { ok: true, loginGated: true, url, title, content: "", statusCode };
      }
      return { ok: true, loginGated: false, url, title, content, statusCode };
    }

    // Still rate-limited after retries: a public page can be fetched directly instead
    // (LinkedIn never is, so report the real reason rather than a fake auth wall).
    const rateLimited = RETRY_STATUSES.has(res.status);
    if ((res.status !== 404 && res.status !== 0 && !rateLimited) || (rateLimited && isLinkedInUrl(url))) {
      // Non-fallback-worthy error — treat as failed but not login-gated
      return { ok: false, loginGated: false, url, title: "", content: "", reason: `KEENABLE_HTTP_${res.status}` };
    }
    // 404 or rate-limited → fall through to direct fetch
  } catch {
    // Network error → fall through to direct fetch
  }

  // Fix 3: never scrape LinkedIn directly
  if (isLinkedInUrl(url)) {
    return { ok: true, loginGated: true, url, title: "", content: "", reason: "LINKEDIN_AUTHWALL_SKIPPED" };
  }

  // Fallback: direct fetch
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "VerifyrBot/1.0" },
      signal: AbortSignal.timeout(5000),
    });

    const statusCode = res.status;
    const rawHtml = await res.text();
    const content = stripHtml(rawHtml);

    // Extract title from HTML
    const titleMatch = rawHtml.match(/<title[^>]*>([^<]*)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : "";

    if (isLoginWall(title, content, statusCode)) {
      return { ok: true, loginGated: true, url, title, content: "", statusCode };
    }
    return { ok: true, loginGated: false, url, title, content, statusCode };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, loginGated: false, url, title: "", content: "", reason: msg };
  }
}

// Fix 5: human-readable labels via { pattern, label } pairs
const URL_PAID_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /\/press-releases?\//i, label: "URL: /press-releases/" },
  { pattern: /\/sponsored\//i,       label: "URL: /sponsored/" },
  { pattern: /\/partner-content\//i, label: "URL: /partner-content/" },
  { pattern: /\/brandvoice\//i,      label: "URL: /brandvoice/" },
  { pattern: /prnewswire\.com/i,     label: "Wire Domain: prnewswire.com" },
  { pattern: /globenewswire\.com/i,  label: "Wire Domain: globenewswire.com" },
  { pattern: /accesswire\.com/i,     label: "Wire Domain: accesswire.com" },
  { pattern: /businesswire\.com/i,   label: "Wire Domain: businesswire.com" },
  { pattern: /einpresswire\.com/i,   label: "Wire Domain: einpresswire.com" },
];

const TEXT_PAID_PATTERNS: { pattern: RegExp; label: string }[] = [
  { pattern: /pr newswire/i,                 label: "Wire: PR Newswire" },
  { pattern: /globenewswire/i,               label: "Wire: GlobeNewswire" },
  { pattern: /accesswire/i,                  label: "Wire: Accesswire" },
  { pattern: /business wire/i,               label: "Wire: Business Wire" },
  { pattern: /sponsored content/i,           label: "Disclaimer: Sponsored Content" },
  { pattern: /paid post/i,                   label: "Disclaimer: Paid Post" },
  { pattern: /partner content/i,             label: "Disclaimer: Partner Content" },
  { pattern: /brandvoice/i,                  label: "Disclaimer: BrandVoice" },
  { pattern: /paid distribution/i,           label: "Disclaimer: Paid Distribution" },
  { pattern: /press release distributed by/i, label: "Disclaimer: Press Release" },
  { pattern: /by\s+staff\b/i,               label: "Ghost Byline: Staff" },
  { pattern: /by\s+contributor\b/i,         label: "Ghost Byline: Contributor" },
  { pattern: /newsroom staff/i,             label: "Ghost Byline: Newsroom Staff" },
];

export function detectPaidPrSignals(url: string, content: string): string[] {
  const flags = new Set<string>();

  for (const { pattern, label } of URL_PAID_PATTERNS) {
    if (pattern.test(url)) flags.add(label);
  }

  for (const { pattern, label } of TEXT_PAID_PATTERNS) {
    if (pattern.test(content)) flags.add(label);
  }

  return Array.from(flags);
}
