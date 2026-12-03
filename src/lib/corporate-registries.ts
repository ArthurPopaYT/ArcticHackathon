// Live government and historical registries. No API keys needed.
//
// - Finland PRH / YTJ open data (avoindata.prh.fi): official business ID,
//   registration date and status of Finnish companies.
// - US SEC EDGAR full-text search (efts.sec.gov): Form D (private funding rounds,
//   lists executives as "related persons"), S-1 (IPO) and 10-K (annual report).
// - Internet Archive Wayback CDX (web.archive.org): first capture of a URL. Works
//   even when the Keenable Time Machine returns 403.
//
// Every function uses native fetch, an 8 s timeout by default, and never throws:
// network or API trouble comes back as status "UNAVAILABLE".
//
// How to read the results:
// - A registry record is independent evidence: the candidate cannot write it.
// - NOT_FOUND is not proof of a lie. PRH only lists Finnish entities, EDGAR only
//   US filers, and the Wayback Machine does not crawl every site.

export type RegistryStatus = "FOUND" | "NOT_FOUND" | "UNAVAILABLE";

export interface RegistryOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 8_000;

/** SEC asks automated clients to declare who they are. Override with SEC_EDGAR_USER_AGENT. */
const SEC_USER_AGENT =
  (typeof process !== "undefined" && process.env.SEC_EDGAR_USER_AGENT) || "VerifyrHackathon contact@verifyr.app";
const GENERIC_USER_AGENT = "VerifyrHackathon (+https://github.com/ArthurPopaYT/ArcticHackathon)";

async function getJson(
  url: string,
  headers: Record<string, string>,
  options: RegistryOptions = {}
): Promise<{ ok: true; status: number; data: unknown } | { ok: false; status?: number; error: string }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl(url, {
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
    if (!res.ok) return { ok: false, status: res.status, error: `HTTP ${res.status}` };
    const text = await res.text();
    if (!text.trim()) return { ok: true, status: res.status, data: null };
    return { ok: true, status: res.status, data: JSON.parse(text) };
  } catch (err) {
    const name = err instanceof Error ? err.name : "Error";
    return { ok: false, error: name === "TimeoutError" || name === "AbortError" ? "timeout" : `${name}: ${String((err as Error)?.message ?? err)}` };
  }
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
}
function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
function asString(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

const LEGAL_SUFFIX = /\b(oyj|oy|ab|abp|ky|ry|tmi|osakeyhtiö|ltd|limited|inc|incorporated|corp|corporation|llc|plc|gmbh|ag|sa|bv|co)\.?$/i;

/** "Supercell Oy" → "supercell"; "Nokia Oyj" → "nokia". */
export function normalizeCompanyName(name: string): string {
  let s = name.toLowerCase().replace(/[,.]/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 2; i++) s = s.replace(LEGAL_SUFFIX, "").trim();
  return s;
}

function earliestIso(dates: Array<string | undefined>): string | undefined {
  return dates.filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}/.test(d)).sort()[0];
}

// ───────────────────────────── Finland PRH / YTJ ─────────────────────────────

export interface PrhCompany {
  businessId: string;
  name: string;
  otherNames: string[];
  /** Trade-register registration date. */
  registrationDate?: string;
  businessIdDate?: string;
  /** Earliest of the two dates above: the first official trace of the entity. */
  earliestRegistryDate?: string;
  companyForm?: string;
  active: boolean;
  endDate?: string;
  situations: string[];
  website?: string;
  mainBusinessLine?: string;
  sourceUrl: string;
}

export interface PrhCompanyResult {
  query: string;
  status: RegistryStatus;
  match?: PrhCompany;
  /** How the match was chosen. EXACT = a registered or auxiliary name equals the query. */
  matchQuality?: "EXACT" | "SINGLE_RESULT" | "BEST_GUESS";
  candidates: Array<{ businessId: string; name: string; registrationDate?: string }>;
  totalResults: number;
  note: string;
}

const PRH_BASE = "https://avoindata.prh.fi/opendata-ytj-api/v3/companies";

function englishDescription(v: unknown): string | undefined {
  const descs = asArray(asRecord(v).descriptions).map(asRecord);
  return asString(descs.find((d) => d.languageCode === "3")?.description) ?? asString(descs[0]?.description);
}

function toPrhCompany(raw: unknown): PrhCompany | null {
  const c = asRecord(raw);
  const bid = asRecord(c.businessId);
  const businessId = asString(bid.value);
  if (!businessId) return null;
  const names = asArray(c.names).map(asRecord);
  // type "1" = registered name, "2" = parallel name, "3" = auxiliary (trade) name.
  const current = names.find((n) => n.type === "1" && !n.endDate) ?? names.find((n) => n.type === "1") ?? names[0];
  const name = asString(current?.name) ?? businessId;
  const registrationDate = asString(c.registrationDate);
  const businessIdDate = asString(bid.registrationDate);
  const endDate = asString(c.endDate);
  return {
    businessId,
    name,
    otherNames: names.map((n) => asString(n.name)).filter((n): n is string => !!n && n !== name),
    registrationDate,
    businessIdDate,
    earliestRegistryDate: earliestIso([registrationDate, businessIdDate]),
    companyForm: englishDescription(asArray(c.companyForms)[0]),
    active: !endDate,
    endDate,
    situations: asArray(c.companySituations).map(englishDescription).filter((s): s is string => !!s),
    website: asString(asRecord(c.website).url),
    mainBusinessLine: englishDescription(c.mainBusinessLine),
    sourceUrl: `https://tietopalvelu.ytj.fi/yritys/${encodeURIComponent(businessId)}`,
  };
}

/**
 * Look up a Finnish company in the official PRH/YTJ open data API.
 * Example: checkFinnishPrhCompany("Supercell") → 2336509-6, registered 2010-07-16.
 */
export async function checkFinnishPrhCompany(companyName: string, options: RegistryOptions = {}): Promise<PrhCompanyResult> {
  const query = (companyName ?? "").trim();
  const empty = (status: RegistryStatus, note: string): PrhCompanyResult => ({ query, status, candidates: [], totalResults: 0, note });
  if (query.length < 2) return empty("NOT_FOUND", "Company name is empty.");

  const target = normalizeCompanyName(query);
  const hasSuffix = normalizeCompanyName(query) !== query.toLowerCase().trim();
  // A bare "Nokia" matches ~1000 names (Nokian …); retry with the legal forms if needed.
  const attempts = hasSuffix ? [query] : [query, `${query} Oy`, `${query} Oyj`];

  let lastError = "";
  let anySuccess = false;
  let fallback: PrhCompanyResult | null = null;

  for (const attempt of attempts) {
    const res = await getJson(`${PRH_BASE}?name=${encodeURIComponent(attempt)}`, {}, options);
    if (!res.ok) {
      lastError = res.error;
      // The service itself is down or slow: retrying with "Oy"/"Oyj" would only triple the wait.
      if (!anySuccess) break;
      continue;
    }
    anySuccess = true;
    const body = asRecord(res.data);
    const companies = asArray(body.companies).map(toPrhCompany).filter((c): c is PrhCompany => c !== null);
    const totalResults = typeof body.totalResults === "number" ? body.totalResults : companies.length;
    if (companies.length === 0) continue;

    const exact = companies.filter((c) => [c.name, ...c.otherNames].some((n) => normalizeCompanyName(n) === target));
    // Prefer an active entity, then the oldest registration.
    exact.sort((a, b) => Number(b.active) - Number(a.active) || (a.earliestRegistryDate ?? "9").localeCompare(b.earliestRegistryDate ?? "9"));
    const candidates = companies.slice(0, 5).map((c) => ({ businessId: c.businessId, name: c.name, registrationDate: c.registrationDate }));

    if (exact.length > 0) {
      const m = exact[0];
      return {
        query,
        status: "FOUND",
        match: m,
        matchQuality: "EXACT",
        candidates,
        totalResults,
        note: `${m.name} (${m.businessId}) is in the Finnish trade register since ${m.registrationDate ?? "unknown"}${m.active ? "" : `, ended ${m.endDate}`}.`,
      };
    }
    if (companies.length === 1 && !fallback) {
      fallback = {
        query,
        status: "FOUND",
        match: companies[0],
        matchQuality: "SINGLE_RESULT",
        candidates,
        totalResults,
        note: `Only one PRH result: ${companies[0].name} (${companies[0].businessId}). The name is not an exact match, so confirm it is the same company.`,
      };
    } else if (!fallback) {
      fallback = {
        query,
        status: "NOT_FOUND",
        candidates,
        totalResults,
        note: `No exact name match among ${totalResults} PRH results. Closest: ${candidates.map((c) => c.name).join(", ")}.`,
      };
    }
  }

  if (fallback) return fallback;
  if (!anySuccess) return empty("UNAVAILABLE", `PRH API unavailable (${lastError}).`);
  return empty("NOT_FOUND", "No company with this name in the Finnish registers. Companies outside Finland are not listed here.");
}

// ───────────────────────────── US SEC EDGAR ─────────────────────────────

export interface SecFiling {
  form: string;
  fileDate: string;
  entityName: string;
  cik: string;
  accessionNumber: string;
  documentUrl: string;
  filingIndexUrl: string;
}

export interface SecEdgarResult {
  query: string;
  status: RegistryStatus;
  totalHits: number;
  /** One entry per filing (EDGAR full-text search returns one hit per document). */
  filings: SecFiling[];
  entities: string[];
  formCounts: Record<string, number>;
  earliestFilingDate?: string;
  searchUrl: string;
  note: string;
}

const SEC_FORMS = "D,S-1,10-K";

/**
 * Full-text search of SEC EDGAR filings (Form D, S-1, 10-K) for a company or person.
 * A person's name inside a Form D means the issuer listed them as an executive,
 * director or promoter of a funding round.
 */
export async function checkSecEdgarEntity(companyOrName: string, options: RegistryOptions = {}): Promise<SecEdgarResult> {
  const query = (companyOrName ?? "").trim();
  const q = `"${query.replace(/"/g, "")}"`;
  const apiUrl = `https://efts.sec.gov/LATEST/search-index?q=${encodeURIComponent(q)}&forms=${encodeURIComponent(SEC_FORMS)}`;
  const searchUrl = `https://www.sec.gov/edgar/search/#/q=${encodeURIComponent(q)}&forms=${encodeURIComponent(SEC_FORMS)}`;
  const base = { query, totalHits: 0, filings: [], entities: [], formCounts: {}, searchUrl };
  if (query.length < 2) return { ...base, status: "NOT_FOUND", note: "Query is empty." };

  const res = await getJson(apiUrl, { "User-Agent": SEC_USER_AGENT }, options);
  if (!res.ok) return { ...base, status: "UNAVAILABLE", note: `SEC EDGAR search unavailable (${res.error}).` };

  const hits = asRecord(asRecord(res.data).hits);
  const total = asRecord(hits.total);
  const totalHits = typeof total.value === "number" ? total.value : 0;

  const byAccession = new Map<string, SecFiling>();
  for (const h of asArray(hits.hits).map(asRecord)) {
    const src = asRecord(h._source);
    const id = asString(h._id) ?? "";
    const [adshFromId, fileName = ""] = id.split(":");
    const accessionNumber = asString(src.adsh) ?? adshFromId;
    if (!accessionNumber || byAccession.has(accessionNumber)) continue;
    const cikPadded = asString(asArray(src.ciks)[0]) ?? "";
    const cik = cikPadded.replace(/^0+/, "");
    const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accessionNumber.replace(/-/g, "")}`;
    byAccession.set(accessionNumber, {
      form: asString(src.form) ?? asString(src.file_type) ?? "?",
      fileDate: asString(src.file_date) ?? "",
      entityName: (asString(asArray(src.display_names)[0]) ?? "").replace(/\s+\(CIK \d+\)$/, "").replace(/\s{2,}/g, " ").trim(),
      cik,
      accessionNumber,
      documentUrl: fileName ? `${folder}/${fileName}` : `${folder}/${accessionNumber}-index.htm`,
      filingIndexUrl: `${folder}/${accessionNumber}-index.htm`,
    });
  }

  const filings = Array.from(byAccession.values()).sort((a, b) => a.fileDate.localeCompare(b.fileDate));
  const formCounts: Record<string, number> = {};
  for (const f of filings) formCounts[f.form] = (formCounts[f.form] ?? 0) + 1;
  // Most frequent filer first: a full-text hit can come from another company's filing.
  const entityCounts = new Map<string, number>();
  for (const f of filings) if (f.entityName) entityCounts.set(f.entityName, (entityCounts.get(f.entityName) ?? 0) + 1);
  const entities = Array.from(entityCounts.entries()).sort((x, y) => y[1] - x[1]).map(([name]) => name);

  if (filings.length === 0) {
    return {
      ...base,
      status: "NOT_FOUND",
      note: "No Form D, S-1 or 10-K mentions this name. Most private and non-US companies never file with the SEC.",
    };
  }
  return {
    query,
    status: "FOUND",
    totalHits,
    filings,
    entities,
    formCounts,
    earliestFilingDate: filings[0].fileDate || undefined,
    searchUrl,
    note: `${totalHits} matching documents in ${filings.length} filings (${Object.entries(formCounts).map(([f, n]) => `${n}× ${f}`).join(", ")}) by ${entities.slice(0, 3).join(", ")}. Full-text match: open the filing to confirm the person's role.`,
  };
}

// ───────────────────────────── Wayback Machine CDX ─────────────────────────────

export interface WaybackCapture {
  timestamp: string;
  date: string;
  originalUrl: string;
  statusCode: string;
  snapshotUrl: string;
}

export interface WaybackResult {
  target: string;
  status: RegistryStatus;
  firstCapture?: WaybackCapture;
  /** First capture that returned HTTP 200 (the first one is often a redirect). */
  firstOkCapture?: WaybackCapture;
  captures: WaybackCapture[];
  claimedStartYear?: number;
  /** True when the first capture is more than a year after the claimed start. Weak signal only. */
  laterThanClaim?: boolean;
  note: string;
}

/** "20121201033303" → "2012-12-01T03:33:03Z". */
export function waybackTimestampToIso(ts: string): string {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})?(\d{2})?(\d{2})?/.exec(ts);
  if (!m) return "";
  return `${m[1]}-${m[2]}-${m[3]}T${m[4] ?? "00"}:${m[5] ?? "00"}:${m[6] ?? "00"}Z`;
}

function toWaybackTarget(urlOrDomain: string): string {
  const s = (urlOrDomain ?? "").trim();
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const path = u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "");
    return `${u.hostname.replace(/^www\./i, "")}${path}`;
  } catch {
    return s.replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");
  }
}

/**
 * Earliest Internet Archive capture of a URL or domain.
 * Optional claimedStartYear marks whether the first capture is much later than claimed.
 */
export async function checkWaybackFirstCapture(
  urlOrDomain: string,
  options: RegistryOptions & { claimedStartYear?: number } = {}
): Promise<WaybackResult> {
  const target = toWaybackTarget(urlOrDomain);
  const claimedStartYear = options.claimedStartYear;
  const base = { target, captures: [], claimedStartYear };
  if (!target || !target.includes(".")) return { ...base, status: "NOT_FOUND", note: "Not a URL or domain." };

  const url = `https://web.archive.org/cdx/search/cdx?url=${encodeURIComponent(target)}&output=json&limit=3&collapse=timestamp:6`;
  const res = await getJson(url, { "User-Agent": GENERIC_USER_AGENT }, options);
  if (!res.ok) return { ...base, status: "UNAVAILABLE", note: `Wayback CDX unavailable (${res.error}).` };

  const rows = asArray(res.data).map(asArray);
  const header = rows[0]?.map((h) => String(h)) ?? [];
  const col = (name: string, fallback: number) => (header.indexOf(name) >= 0 ? header.indexOf(name) : fallback);
  const iTs = col("timestamp", 1);
  const iUrl = col("original", 2);
  const iStatus = col("statuscode", 4);

  const captures: WaybackCapture[] = rows
    .slice(1)
    .map((r) => {
      const timestamp = String(r[iTs] ?? "");
      const originalUrl = String(r[iUrl] ?? "");
      return {
        timestamp,
        date: waybackTimestampToIso(timestamp),
        originalUrl,
        statusCode: String(r[iStatus] ?? ""),
        snapshotUrl: `https://web.archive.org/web/${timestamp}/${originalUrl}`,
      };
    })
    .filter((c) => c.date)
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));

  if (captures.length === 0) {
    return {
      ...base,
      status: "NOT_FOUND",
      note: `The Wayback Machine has no capture of ${target}. Not captured does not mean the site did not exist.`,
    };
  }

  const firstCapture = captures[0];
  const firstOkCapture = captures.find((c) => c.statusCode === "200");
  const firstYear = Number(firstCapture.date.slice(0, 4));
  const laterThanClaim = typeof claimedStartYear === "number" ? firstYear > claimedStartYear + 1 : undefined;

  let note = `First Wayback capture of ${target}: ${firstCapture.date.slice(0, 10)} (HTTP ${firstCapture.statusCode}).`;
  if (laterThanClaim) {
    note += ` That is more than a year after the claimed start (${claimedStartYear}). Weak signal: many sites are crawled late.`;
  }
  note += " A capture shows the URL existed then, not who owned it.";

  return { ...base, status: "FOUND", firstCapture, firstOkCapture, captures, laterThanClaim, note };
}

// ───────────────────────────── Anchors for the timeline engine ─────────────────────────────

/**
 * Turn registry results into anchor dates for auditTimelineConsistency().
 * Keys carry the source as a prefix ("prh:", "wayback:") so the timeline engine
 * knows how much weight each date can carry.
 *
 * SEC filings are left out on purpose: a first Form D shows when a company first
 * raised money, not when it was founded, so it is not a lower bound for any claim.
 */
export function toAnchorDates(results: { prh?: PrhCompanyResult[]; wayback?: WaybackResult[] }): Record<string, string> {
  const anchors: Record<string, string> = {};
  for (const r of results.prh ?? []) {
    if (r.status === "FOUND" && r.match?.earliestRegistryDate) anchors[`prh:${r.match.name}`] = r.match.earliestRegistryDate;
  }
  for (const r of results.wayback ?? []) {
    if (r.status === "FOUND" && r.firstCapture) anchors[`wayback:${r.target}`] = r.firstCapture.date.slice(0, 10);
  }
  return anchors;
}
