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
    const res = await fetch(`${BASE_URL}/v1/search`, {
      method: "POST",
      headers: keenableHeaders(apiKey),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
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

    if (res.status === 403) {
      let body: unknown;
      try { body = await res.json(); } catch { body = {}; }
      const reason = typeof body === "object" && body !== null
        ? (body as Record<string, unknown>).reason ?? (body as Record<string, unknown>).error
        : undefined;
      const reasonStr = typeof reason === "string" ? reason.toLowerCase() : "";
      if (reasonStr.includes("time_machine") || reasonStr.includes("not_enabled") || reasonStr.includes("disabled")) {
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

  // Try Keenable /v1/fetch first
  try {
    const res = await fetch(`${BASE_URL}/v1/fetch`, {
      method: "POST",
      headers: keenableHeaders(apiKey),
      body: JSON.stringify({ url }),
      signal: AbortSignal.timeout(15000),
    });

    if (res.ok) {
      const payload = await res.json() as Record<string, unknown>;
      const title = typeof payload.title === "string" ? payload.title : "";
      const content = typeof payload.content === "string" ? payload.content :
                      typeof payload.text === "string" ? payload.text : "";
      const statusCode = typeof payload.statusCode === "number" ? payload.statusCode :
                         typeof payload.status_code === "number" ? payload.status_code : undefined;

      if (isLoginWall(title, content, statusCode)) {
        return { ok: true, loginGated: true, url, title, content: "", statusCode };
      }
      return { ok: true, loginGated: false, url, title, content, statusCode };
    }

    if (res.status !== 404 && res.status !== 0) {
      // Non-fallback-worthy error — treat as failed but not login-gated
      return { ok: false, loginGated: false, url, title: "", content: "", reason: `KEENABLE_HTTP_${res.status}` };
    }
    // 404 → fall through to direct fetch
  } catch {
    // Network error → fall through to direct fetch
  }

  // Fallback: direct fetch
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "VerifyrBot/1.0" },
      signal: AbortSignal.timeout(10000),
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

const URL_PAID_PATTERNS: RegExp[] = [
  /\/press-releases?\//i,
  /\/sponsored\//i,
  /\/partner-content\//i,
  /\/brandvoice\//i,
  /prnewswire\.com/i,
  /globenewswire\.com/i,
  /accesswire\.com/i,
  /businesswire\.com/i,
  /einpresswire\.com/i,
];

const TEXT_PAID_PATTERNS: RegExp[] = [
  /pr newswire/i,
  /globenewswire/i,
  /accesswire/i,
  /business wire/i,
  /sponsored content/i,
  /paid post/i,
  /partner content/i,
  /brandvoice/i,
  /paid distribution/i,
  /press release distributed by/i,
  /by\s+staff\b/i,
  /by\s+contributor\b/i,
  /newsroom staff/i,
];

export function detectPaidPrSignals(url: string, content: string): string[] {
  const flags = new Set<string>();

  for (const pattern of URL_PAID_PATTERNS) {
    if (pattern.test(url)) flags.add(pattern.source);
  }

  for (const pattern of TEXT_PAID_PATTERNS) {
    if (pattern.test(content)) flags.add(pattern.source);
  }

  return Array.from(flags);
}
