// Hard third-party registry receipts: RDAP (domain registration), arXiv (papers),
// npm + PyPI (packages). No API keys, native fetch, 8 s timeouts, graceful fallback:
// every function resolves (never throws) and reports UNAVAILABLE when a registry is down.
//
// Interpretation rules (shown to the user in `detail`):
// - A domain registered after the claimed start year is a *prompt to ask*, not proof:
//   companies sometimes buy their final domain later.
// - arXiv author search is fuzzy, so a paper counts only if the exact normalized
//   name appears in its author list. A common name can still be a namesake.
// - Package maintainer lists show registry usernames; "not a maintainer" is not
//   proof of a false claim (contributors are often not listed maintainers).

const TIMEOUT_MS = 8_000;
const USER_AGENT = "Verifyr/0.1 (Arctic Express hackathon; verification demo)";

export type RegistryStatus = "FOUND" | "NOT_FOUND" | "UNAVAILABLE";

async function getWithTimeout(url: string, accept = "application/json", timeoutMs = TIMEOUT_MS): Promise<Response | null> {
  try {
    return await fetch(url, {
      headers: { Accept: accept, "User-Agent": USER_AGENT },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    return null;
  }
}

function normalizePerson(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(.*?\)/g, " ")
    .replace(/^@/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ── RDAP: domain registration date ────────────────────────────────────────────

export interface DomainRegistrationResult {
  domain: string;
  status: RegistryStatus;
  registeredAt?: string;
  ageYears?: number;
  claimedStartYear?: number;
  backdatedMismatch: boolean;
  detail: string;
  source: string;
}

const SECOND_LEVEL_LABELS = new Set(["co", "com", "org", "net", "ac", "gov", "edu", "ltd", "plc"]);

/** "https://www.blog.example.co.uk/x" → "example.co.uk". Good enough for common TLDs. */
export function registrableDomain(urlOrDomain: string): string {
  let host = urlOrDomain.trim().toLowerCase();
  try {
    host = new URL(/^https?:\/\//.test(host) ? host : `https://${host}`).hostname;
  } catch {
    host = host.replace(/^https?:\/\//, "").split(/[/?#]/)[0];
  }
  const labels = host.replace(/^www\./, "").split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const tld = labels[labels.length - 1];
  const sld = labels[labels.length - 2];
  const take = tld.length === 2 && SECOND_LEVEL_LABELS.has(sld) ? 3 : 2;
  return labels.slice(-take).join(".");
}

export async function checkDomainRegistrationRdap(
  urlOrDomain: string,
  claimedStartYear?: number
): Promise<DomainRegistrationResult> {
  const domain = registrableDomain(urlOrDomain);
  const source = `https://rdap.org/domain/${domain}`;
  const base = { domain, claimedStartYear, source, backdatedMismatch: false };

  if (!domain || !domain.includes(".")) {
    return { ...base, status: "UNAVAILABLE", detail: `"${urlOrDomain}" is not a domain.` };
  }

  const res = await getWithTimeout(source, "application/rdap+json, application/json");
  if (!res) return { ...base, status: "UNAVAILABLE", detail: "RDAP lookup timed out or failed. Not checked; no penalty." };
  if (res.status === 404) {
    return {
      ...base,
      status: "NOT_FOUND",
      detail: `${domain} is not registered (RDAP 404). A company claiming this domain should be asked about it.`,
    };
  }
  if (!res.ok) return { ...base, status: "UNAVAILABLE", detail: `RDAP returned HTTP ${res.status}. Not checked; no penalty.` };

  let events: Array<{ eventAction?: string; eventDate?: string }> = [];
  try {
    const json = (await res.json()) as { events?: Array<{ eventAction?: string; eventDate?: string }> };
    events = Array.isArray(json.events) ? json.events : [];
  } catch {
    return { ...base, status: "UNAVAILABLE", detail: "RDAP answer was not valid JSON. Not checked; no penalty." };
  }

  const registeredAt = events.find((e) => e.eventAction === "registration")?.eventDate;
  if (!registeredAt) {
    return { ...base, status: "FOUND", detail: `${domain} exists but its registry does not publish a registration date.` };
  }

  const registered = new Date(registeredAt);
  const ageYears = Math.round(((Date.now() - registered.getTime()) / (365.25 * 24 * 3600 * 1000)) * 10) / 10;
  const regYear = registered.getUTCFullYear();
  // One year of grace: a company founded in 2020 often registers its domain in 2021.
  const backdatedMismatch = claimedStartYear !== undefined && regYear > claimedStartYear + 1;

  return {
    ...base,
    status: "FOUND",
    registeredAt,
    ageYears,
    backdatedMismatch,
    detail: backdatedMismatch
      ? `${domain} was registered on ${registeredAt.slice(0, 10)}, ${regYear - (claimedStartYear ?? regYear)} years after the claimed start in ${claimedStartYear}. Ask whether the company used another domain before.`
      : claimedStartYear !== undefined
        ? `${domain} was registered on ${registeredAt.slice(0, 10)}, consistent with the claimed start in ${claimedStartYear}.`
        : `${domain} was registered on ${registeredAt.slice(0, 10)} (${ageYears} years ago).`,
  };
}

// ── arXiv: papers by author ───────────────────────────────────────────────────

export interface ArxivPaper {
  arxivId: string;
  title: string;
  published: string;
  updated: string;
  authors: string[];
  url: string;
}

export interface ArxivAuthorResult {
  name: string;
  status: RegistryStatus;
  /** Papers whose author list contains the exact normalized name. */
  papers: ArxivPaper[];
  /** How many hits arXiv's fuzzy search returned before exact-name filtering. */
  rawHits: number;
  detail: string;
  source: string;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(xml: string, name: string): string {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? decodeXml(m[1]) : "";
}

/** Parses an arXiv Atom feed without dependencies. Exported for tests. */
export function parseArxivAtom(xml: string): ArxivPaper[] {
  const entries = xml.match(/<entry>[\s\S]*?<\/entry>/g) ?? [];
  return entries.map((entry) => {
    const idUrl = tag(entry, "id");
    const arxivId = idUrl.replace(/^https?:\/\/arxiv\.org\/abs\//, "");
    const authors = (entry.match(/<author>[\s\S]*?<\/author>/g) ?? []).map((a) => tag(a, "name")).filter(Boolean);
    return {
      arxivId,
      title: tag(entry, "title"),
      published: tag(entry, "published"),
      updated: tag(entry, "updated"),
      authors,
      url: idUrl.replace(/^http:/, "https:"),
    };
  });
}

/**
 * arXiv's API can take ~15-20 s on a cold query (then answers from cache in <0.1 s).
 * Default stays at 8 s; pass a larger timeoutMs when the call runs off the critical path.
 */
export async function checkArxivAuthor(name: string, maxResults = 5, timeoutMs = TIMEOUT_MS): Promise<ArxivAuthorResult> {
  const clean = name.replace(/\(.*?\)/g, " ").replace(/\s+/g, " ").trim();
  const query = `au:"${clean}"`;
  const source = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(query)}&max_results=${maxResults}`;
  const base = { name: clean, source };

  if (clean.split(" ").length < 2) {
    return { ...base, status: "UNAVAILABLE", papers: [], rawHits: 0, detail: "Need a first and last name to search arXiv." };
  }

  const res = await getWithTimeout(source, "application/atom+xml", timeoutMs);
  if (!res || !res.ok) {
    return { ...base, status: "UNAVAILABLE", papers: [], rawHits: 0, detail: "arXiv did not answer in time. Not checked; no penalty." };
  }

  const all = parseArxivAtom(await res.text());
  const target = normalizePerson(clean);
  const papers = all.filter((p) => p.authors.some((a) => normalizePerson(a) === target));

  return {
    ...base,
    status: papers.length > 0 ? "FOUND" : "NOT_FOUND",
    papers,
    rawHits: all.length,
    detail:
      papers.length > 0
        ? `${papers.length} arXiv paper(s) list "${clean}" as an author (newest: ${papers[0].arxivId}, "${papers[0].title}"). A common name can still be a namesake: match the paper topic to the claim.`
        : `No arXiv paper lists "${clean}" as an author. Only relevant if the candidate claims arXiv papers.`,
  };
}

// ── npm + PyPI: packages ──────────────────────────────────────────────────────

export interface PackageCheck {
  packageName: string;
  registry: "npm" | "pypi";
  status: RegistryStatus;
  url: string;
  createdAt?: string;
  latestVersion?: string;
  maintainers: string[];
  candidateIsMaintainer: boolean;
  detail: string;
}

function personMatches(candidate: string, people: string[]): boolean {
  const c = normalizePerson(candidate);
  const cCompact = c.replace(/ /g, "");
  if (!c) return false;
  return people.some((p) => {
    const n = normalizePerson(p);
    return n === c || n.replace(/ /g, "") === cCompact || n.split(" ").includes(cCompact) || n.includes(c);
  });
}

async function checkNpm(pkg: string, candidate: string): Promise<PackageCheck> {
  const encoded = pkg.startsWith("@") ? `@${encodeURIComponent(pkg.slice(1))}` : encodeURIComponent(pkg);
  const url = `https://registry.npmjs.org/${encoded}`;
  const base = { packageName: pkg, registry: "npm" as const, url: `https://www.npmjs.com/package/${pkg}` };
  const res = await getWithTimeout(url);
  if (!res) return { ...base, status: "UNAVAILABLE", maintainers: [], candidateIsMaintainer: false, detail: "npm did not answer in time." };
  if (res.status === 404) return { ...base, status: "NOT_FOUND", maintainers: [], candidateIsMaintainer: false, detail: `No npm package named "${pkg}".` };
  if (!res.ok) return { ...base, status: "UNAVAILABLE", maintainers: [], candidateIsMaintainer: false, detail: `npm returned HTTP ${res.status}.` };

  const json = (await res.json()) as {
    time?: Record<string, string>;
    "dist-tags"?: { latest?: string };
    maintainers?: Array<{ name?: string; email?: string }>;
    author?: { name?: string; email?: string } | string;
  };
  const maintainers = (json.maintainers ?? []).map((m) => m.name ?? "").filter(Boolean);
  const author = typeof json.author === "string" ? json.author : json.author?.name;
  const people = [...maintainers, ...(author ? [author] : [])];
  const isMaintainer = personMatches(candidate, people);
  const createdAt = json.time?.created;
  return {
    ...base,
    status: "FOUND",
    createdAt,
    latestVersion: json["dist-tags"]?.latest,
    maintainers: people,
    candidateIsMaintainer: isMaintainer,
    detail: `npm "${pkg}" first published ${createdAt?.slice(0, 10) ?? "?"}; ${isMaintainer ? `"${candidate}" is listed as author/maintainer` : `"${candidate}" is not among ${people.slice(0, 5).join(", ") || "the listed maintainers"}`}.`,
  };
}

async function checkPypi(pkg: string, candidate: string): Promise<PackageCheck> {
  const url = `https://pypi.org/pypi/${encodeURIComponent(pkg)}/json`;
  const base = { packageName: pkg, registry: "pypi" as const, url: `https://pypi.org/project/${pkg}/` };
  const res = await getWithTimeout(url);
  if (!res) return { ...base, status: "UNAVAILABLE", maintainers: [], candidateIsMaintainer: false, detail: "PyPI did not answer in time." };
  if (res.status === 404) return { ...base, status: "NOT_FOUND", maintainers: [], candidateIsMaintainer: false, detail: `No PyPI package named "${pkg}".` };
  if (!res.ok) return { ...base, status: "UNAVAILABLE", maintainers: [], candidateIsMaintainer: false, detail: `PyPI returned HTTP ${res.status}.` };

  const json = (await res.json()) as {
    info?: { author?: string | null; author_email?: string | null; maintainer?: string | null; maintainer_email?: string | null; version?: string };
    releases?: Record<string, Array<{ upload_time_iso_8601?: string; upload_time?: string }>>;
  };
  const info = json.info ?? {};
  // PyPI's JSON has no usernames: use the free-text author/maintainer fields ("Name <email>, Name <email>").
  const people = [info.author, info.author_email, info.maintainer, info.maintainer_email]
    .filter((v): v is string => !!v)
    .flatMap((v) => v.split(","))
    .map((v) => v.replace(/<[^>]*>/g, "").trim())
    .filter(Boolean);
  const uploads = Object.values(json.releases ?? {})
    .flat()
    .map((f) => f.upload_time_iso_8601 ?? (f.upload_time ? `${f.upload_time}Z` : ""))
    .filter(Boolean)
    .sort();
  const createdAt = uploads[0];
  const isMaintainer = personMatches(candidate, people);
  return {
    ...base,
    status: "FOUND",
    createdAt,
    latestVersion: info.version,
    maintainers: Array.from(new Set(people)),
    candidateIsMaintainer: isMaintainer,
    detail: `PyPI "${pkg}" first uploaded ${createdAt?.slice(0, 10) ?? "?"}; ${isMaintainer ? `"${candidate}" is listed as author/maintainer` : `"${candidate}" is not in the author/maintainer fields`}.`,
  };
}

/** Checks each package on both npm and PyPI. Results: one entry per package per registry. */
export async function checkPackageRegistries(packageNames: string[], candidateNameOrHandle: string): Promise<PackageCheck[]> {
  const unique = Array.from(new Set(packageNames.map((p) => p.trim()).filter(Boolean))).slice(0, 10);
  const nested = await Promise.all(
    unique.map((pkg) =>
      Promise.all([checkNpm(pkg, candidateNameOrHandle), pkg.startsWith("@") ? null : checkPypi(pkg, candidateNameOrHandle)])
    )
  );
  return nested.flat().filter((r): r is PackageCheck => r !== null);
}
