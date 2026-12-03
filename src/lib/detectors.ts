/**
 * Verifyr — deterministic LARP & Proof-of-Work detectors.
 *
 * Dependency-free (native fetch only). Safe in Next.js Route Handlers / Server Actions.
 * Every detector returns SIGNALS for a human reviewer — never a verdict about a person.
 */

import type { IdentityWarning } from "../types/dossier";

/* ------------------------------------------------------------------ */
/* Shared types                                                        */
/* ------------------------------------------------------------------ */

export type DetectorFlagCode = "HIGH_FORK_RATIO" | "RECENT_ACCOUNT";

export interface DetectorFlag {
  code: DetectorFlagCode;
  severity: "warning" | "info";
  detail: string;
}

export type GitHubLookupStatus =
  | "ok"
  /** No username supplied (empty / bare github.com). Neutral — NOT a negative signal. */
  | "no_handle"
  | "invalid_handle"
  | "not_found"
  | "rate_limited"
  | "timeout"
  | "error";

export interface GitHubProfileInspection {
  found: boolean;
  status: GitHubLookupStatus;
  username: string | null;
  accountCreatedAt: string | null;
  accountAgeYears: number | null;
  publicRepos: number;
  /** Repo stats below come from the 30 most recently updated repos (one API page). */
  sampledRepos: number;
  originalReposCount: number;
  forkedReposCount: number;
  /** forked / sampled (0..1, 2 dp). 0 when nothing was sampled. */
  forkRatio: number;
  totalOriginalStars: number;
  topLanguages: string[];
  outboundLinks: string[];
  flags: DetectorFlag[];
  note?: string;
}

export interface InspectOptions {
  /** Optional GitHub token (60 -> 5,000 req/h). Falls back to process.env.GITHUB_TOKEN. */
  token?: string;
  timeoutMs?: number;
}

/* ------------------------------------------------------------------ */
/* 1. GitHub profile inspection                                        */
/* ------------------------------------------------------------------ */

const GITHUB_API = "https://api.github.com";
const DEFAULT_TIMEOUT_MS = 8_000;
const HIGH_FORK_RATIO_THRESHOLD = 0.7;
/** Ignore fork ratio on tiny samples (1 fork out of 1 repo is not a signal). */
const MIN_REPOS_FOR_FORK_FLAG = 3;
const RECENT_ACCOUNT_DAYS = 183; // ~6 months
const MS_PER_DAY = 86_400_000;
const GITHUB_USERNAME_RE = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;
const RESERVED_GITHUB_PATHS = new Set([
  "orgs", "settings", "about", "features", "topics", "explore", "marketplace",
  "sponsors", "login", "signup", "pricing", "enterprise", "search", "notifications", "new",
]);

interface GitHubUserResponse {
  login: string;
  created_at: string;
  public_repos: number;
  blog: string | null;
  twitter_username: string | null;
}

interface GitHubRepoResponse {
  fork: boolean;
  stargazers_count: number;
  language: string | null;
  homepage: string | null;
}

type GitHubFetchResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: GitHubLookupStatus; note: string };

function readEnv(name: string): string | undefined {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name];
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

function parseHttpUrl(raw: string | null | undefined): URL | null {
  const s = raw?.trim();
  if (!s) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url;
  } catch {
    return null;
  }
}

/** Accepts "octocat", "@octocat", "github.com/octocat", "https://github.com/octocat/repo?tab=x". */
export function extractGitHubUsername(handleOrUrl: string): string | null {
  let s = handleOrUrl.trim();
  if (!s) return null;
  if (/github\.com/i.test(s)) {
    const url = parseHttpUrl(s);
    if (!url || !/(^|\.)github\.com$/i.test(url.hostname)) return null;
    s = url.pathname.split("/").filter(Boolean)[0] ?? "";
  }
  s = s.replace(/^@/, "");
  if (RESERVED_GITHUB_PATHS.has(s.toLowerCase())) return null;
  return GITHUB_USERNAME_RE.test(s) ? s : null;
}

async function githubGet<T>(
  path: string,
  token: string | undefined,
  timeoutMs: number,
): Promise<GitHubFetchResult<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "verifyr-detectors",
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(`${GITHUB_API}${path}`, { headers, signal: controller.signal });
    if (res.status === 404) return { ok: false, status: "not_found", note: "GitHub user not found." };
    if (res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0")) {
      return { ok: false, status: "rate_limited", note: "GitHub API rate limit hit — add GITHUB_TOKEN or retry later." };
    }
    if (!res.ok) return { ok: false, status: "error", note: `GitHub API responded ${res.status}.` };
    return { ok: true, data: (await res.json()) as T };
  } catch (err) {
    const aborted = err instanceof Error && err.name === "AbortError";
    return aborted
      ? { ok: false, status: "timeout", note: `GitHub API timed out after ${timeoutMs} ms.` }
      : { ok: false, status: "error", note: "GitHub API request failed (network error)." };
  } finally {
    clearTimeout(timer);
  }
}

function emptyInspection(
  username: string | null,
  status: GitHubLookupStatus,
  note: string,
): GitHubProfileInspection {
  return {
    found: false, status, username, accountCreatedAt: null, accountAgeYears: null,
    publicRepos: 0, sampledRepos: 0, originalReposCount: 0, forkedReposCount: 0,
    forkRatio: 0, totalOriginalStars: 0, topLanguages: [], outboundLinks: [], flags: [], note,
  };
}

/**
 * Fetches /users/{user} and /users/{user}/repos?per_page=30&sort=updated.
 * Never throws: 403/404/timeout/network errors return `found: false` with a `status` + `note`.
 */
export async function inspectGitHubProfile(
  handleOrUrl: string,
  options: InspectOptions = {},
): Promise<GitHubProfileInspection> {
  const username = extractGitHubUsername(handleOrUrl);
  if (!username) {
    const bare = /^\s*(?:https?:\/\/)?(?:www\.)?(?:github\.com)?\/?\s*$/i.test(handleOrUrl);
    return bare
      ? emptyInspection(null, "no_handle", "No GitHub username supplied. Not a negative signal — much professional work lives in private repositories.")
      : emptyInspection(null, "invalid_handle", `Could not extract a GitHub username from "${handleOrUrl}".`);
  }
  const token = options.token ?? readEnv("GITHUB_TOKEN");
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const enc = encodeURIComponent(username);

  const [userRes, reposRes] = await Promise.all([
    githubGet<GitHubUserResponse>(`/users/${enc}`, token, timeoutMs),
    githubGet<GitHubRepoResponse[]>(`/users/${enc}/repos?per_page=30&sort=updated`, token, timeoutMs),
  ]);
  if (!userRes.ok) return emptyInspection(username, userRes.status, userRes.note);

  const user = userRes.data;
  const repos = reposRes.ok && Array.isArray(reposRes.data) ? reposRes.data : [];

  const createdMs = Date.parse(user.created_at);
  const ageDays = Number.isNaN(createdMs) ? null : (Date.now() - createdMs) / MS_PER_DAY;
  const accountAgeYears = ageDays === null ? null : round2(ageDays / 365.25);

  const originals = repos.filter((r) => !r.fork);
  const forkedReposCount = repos.length - originals.length;
  const forkRatio = repos.length ? round2(forkedReposCount / repos.length) : 0;
  const totalOriginalStars = originals.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);

  // Languages ranked by number of ORIGINAL repos (forks say nothing about the candidate's own work).
  const langCounts = new Map<string, number>();
  for (const r of originals) {
    if (r.language) langCounts.set(r.language, (langCounts.get(r.language) ?? 0) + 1);
  }
  const topLanguages = [...langCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([lang]) => lang);

  const links = new Set<string>();
  for (const raw of [user.blog, ...originals.map((r) => r.homepage)]) {
    const url = parseHttpUrl(raw);
    if (url) links.add(url.toString());
  }
  if (user.twitter_username) links.add(`https://x.com/${user.twitter_username}`);

  const flags: DetectorFlag[] = [];
  if (repos.length >= MIN_REPOS_FOR_FORK_FLAG && forkRatio > HIGH_FORK_RATIO_THRESHOLD) {
    flags.push({
      code: "HIGH_FORK_RATIO",
      severity: "warning",
      detail: `${forkedReposCount}/${repos.length} recently updated repos are forks (${Math.round(forkRatio * 100)}%). Ask which forks contain the candidate's own commits.`,
    });
  }
  if (ageDays !== null && ageDays < RECENT_ACCOUNT_DAYS) {
    flags.push({
      code: "RECENT_ACCOUNT",
      severity: "warning",
      detail: `Account created ${user.created_at.slice(0, 10)} (${Math.floor(ageDays)} days ago). Long track-record claims should be backed by other sources.`,
    });
  }

  return {
    found: true,
    status: "ok",
    username: user.login,
    accountCreatedAt: user.created_at,
    accountAgeYears,
    publicRepos: user.public_repos,
    sampledRepos: repos.length,
    originalReposCount: originals.length,
    forkedReposCount,
    forkRatio,
    totalOriginalStars,
    topLanguages,
    outboundLinks: [...links],
    flags,
    note: reposRes.ok ? undefined : `Profile found but repo list unavailable: ${reposRes.note}`,
  };
}

/* ------------------------------------------------------------------ */
/* 2. Degree inflation (MOOC / certificate near elite university)      */
/* ------------------------------------------------------------------ */

export interface DegreeInflationMatch {
  credentialKeyword: string;
  institution: string;
  /** Trimmed excerpt (single line) around the match, for the dossier receipt. */
  snippet: string;
  index: number;
  /** Snippet also uses degree wording ("graduate", "degree", "M.Sc"…) — stronger signal. */
  degreeWording: boolean;
  /** Neutral fact about the credential type, for the reviewer. */
  clarification?: string;
}

export interface DegreeInflationResult {
  flagged: boolean;
  matches: DegreeInflationMatch[];
  warningDetail?: string;
}

interface Term {
  label: string;
  re: RegExp;
  /** Institution implied by the keyword itself (e.g. "HarvardX" => Harvard). */
  implies?: string;
}

const CREDENTIAL_TERMS: Term[] = [
  { label: "CS50", re: /\bCS50[a-z]*\b/gi },
  { label: "HarvardX", re: /\bHarvardX\b/gi, implies: "Harvard" },
  { label: "MITx", re: /\bMITx\b/gi, implies: "MIT" },
  { label: "MIT OpenCourseWare", re: /\bMIT\s+OpenCourseWare\b|\bOCW\b/gi, implies: "MIT" },
  { label: "Stanford Online", re: /\bStanford\s+Online\b/gi, implies: "Stanford" },
  { label: "Coursera", re: /\bCoursera\b/gi },
  { label: "edX", re: /\bedX\b/gi },
  { label: "Executive Education", re: /\bExec(?:utive)?\.?\s+Ed(?:ucation)?\b/gi },
  { label: "Certificate", re: /\bCertificat(?:e|es|ion)\b/gi },
];

const ELITE_TERMS: Term[] = [
  { label: "Harvard", re: /\bHarvard(?!X)\b/gi },
  // Case-sensitive so the German word "mit" does not match; \b excludes "MITx".
  { label: "MIT", re: /\bMIT\b|\bMassachusetts Institute of Technology\b/g },
  { label: "Stanford", re: /\bStanford\b(?!\s+Online)/gi },
  { label: "Oxford", re: /\bOxford\b/gi },
  { label: "Yale", re: /\bYale\b/gi },
  { label: "Berkeley", re: /\b(?:UC\s+)?Berkeley\b/gi },
];

/** Max characters between a credential keyword and an institution on the same line. */
const PROXIMITY_CHARS = 80;

/** Degree-implying wording. If it sits next to a MOOC keyword, the claim reads as a degree. */
const DEGREE_WORDING_RE =
  /\b(?:graduate[ds]?|graduated|alum(?:nus|na|ni)?|degree|bachelor'?s?|master'?s?|B\.?\s?S\.?c?|M\.?\s?S\.?c?|B\.?A\.?|M\.?A\.?|Ph\.?D|MBA|class of)\b/i;

/** Neutral, factual clarifications shown to the reviewer (never an accusation). */
const CREDENTIAL_CLARIFICATIONS: Record<string, string> = {
  CS50: "CS50x is Harvard's free online course (certificate available); it is not a degree programme. See cs50.harvard.edu FAQ.",
  HarvardX: "HarvardX courses are online courses delivered via edX; completion yields a certificate, not a Harvard degree.",
  MITx: "MITx courses are online courses delivered via edX; completion yields a certificate, not an MIT degree.",
  "MIT OpenCourseWare": "MIT OpenCourseWare is free self-study material; it confers no credential.",
  "Stanford Online": "Stanford Online offers courses and professional certificates; most are non-degree.",
  Coursera: "Coursera courses/specialisations from universities yield certificates, not degrees (unless a named degree programme).",
  edX: "edX courses from universities yield certificates, not degrees (unless a named degree programme).",
  "Executive Education": "Executive Education programmes are non-degree; participants typically are not alumni of the degree school.",
  Certificate: "A certificate programme is typically non-degree.",
};

interface Hit { label: string; index: number; end: number; implies?: string }

function findHits(text: string, terms: Term[]): Hit[] {
  const hits: Hit[] = [];
  for (const t of terms) {
    for (const m of text.matchAll(new RegExp(t.re.source, t.re.flags))) {
      const index = m.index ?? 0;
      hits.push({ label: t.label, index, end: index + m[0].length, implies: t.implies });
    }
  }
  return hits;
}

function lineSnippet(text: string, from: number, to: number): string {
  const lineStart = text.lastIndexOf("\n", from - 1) + 1;
  const nl = text.indexOf("\n", to);
  const lineEnd = nl === -1 ? text.length : nl;
  const start = Math.max(lineStart, from - 40);
  const end = Math.min(lineEnd, to + 40);
  const body = text.slice(start, end).replace(/\s+/g, " ").trim();
  return `${start > lineStart ? "…" : ""}${body}${end < lineEnd ? "…" : ""}`;
}

/**
 * Flags MOOC / certificate wording near an elite-university name
 * (e.g. "Harvard — CS50x Certificate" listed under Education).
 * This is a prompt for clarification, NOT evidence that someone did not graduate.
 */
export function detectDegreeInflation(text: string): DegreeInflationResult {
  if (!text?.trim()) return { flagged: false, matches: [] };

  const credentials = findHits(text, CREDENTIAL_TERMS);
  const elites = findHits(text, ELITE_TERMS);
  const matches: DegreeInflationMatch[] = [];
  const seen = new Set<string>();

  const push = (cred: Hit, institution: string, from: number, to: number): void => {
    const snippet = lineSnippet(text, from, to);
    // One match per (institution, snippet): a specific keyword (CS50) wins over the generic "Certificate".
    const key = `${institution}|${snippet}`;
    if (seen.has(key)) return;
    seen.add(key);
    matches.push({
      credentialKeyword: cred.label,
      institution,
      snippet,
      index: from,
      degreeWording: DEGREE_WORDING_RE.test(snippet),
      clarification: CREDENTIAL_CLARIFICATIONS[cred.label],
    });
  };

  for (const cred of credentials) {
    // Keyword already names the institution (HarvardX, MITx, Stanford Online…).
    if (cred.implies) {
      push(cred, cred.implies, cred.index, cred.end);
      continue;
    }
    for (const uni of elites) {
      const from = Math.min(cred.index, uni.index);
      const to = Math.max(cred.end, uni.end);
      const gap = Math.max(uni.index - cred.end, cred.index - uni.end);
      if (gap <= PROXIMITY_CHARS && !text.slice(from, to).includes("\n")) push(cred, uni.label, from, to);
    }
  }

  matches.sort((a, b) => a.index - b.index);
  if (!matches.length) return { flagged: false, matches };

  const institutions = [...new Set(matches.map((m) => m.institution))].join(", ");
  const asDegree = matches.find((m) => m.degreeWording);
  return {
    flagged: true,
    matches,
    warningDetail:
      (asDegree
        ? `Degree wording ("${asDegree.snippet}") is paired with ${asDegree.credentialKeyword}, an online / non-degree credential, at ${asDegree.institution}. `
        : `Online-course / certificate wording appears next to ${institutions}. This may describe a MOOC or executive programme rather than a degree. `) +
      `Not proof of misrepresentation — ask the candidate to clarify the credential type and confirm via the institution's registrar.`,
  };
}

/* ------------------------------------------------------------------ */
/* 3. Link graph (circular org shells / missing backlinks)             */
/* ------------------------------------------------------------------ */

export interface LinkGraphResult {
  /** Claimed org site looks self-published by the candidate and only links back to them. */
  circularShellRisk: boolean;
  /** Claimed org site never links back to the candidate (one-way association). */
  oneWayLinkRisk: boolean;
  /** Anchor is a paid press-release wire: self-reported content, not independent proof. */
  paidPrRisk: boolean;
  notes: string[];
}

/** Paid / self-serve press-release distribution. Anyone can publish here for a fee. */
const PAID_PR_WIRE_SUFFIXES = [
  "prnewswire.com", "prnewswire.co.uk", "businesswire.com", "globenewswire.com", "accesswire.com",
  "einpresswire.com", "einnews.com", "prweb.com", "newswire.com", "openpr.com", "issuewire.com",
  "24-7pressrelease.com", "prlog.org", "newsfilecorp.com", "pr.com", "prfire.co.uk",
];

/** Platform homepages: an anchor pointing at the bare root identifies nobody. */
const PLATFORM_ROOT_HOSTS = new Set([
  "github.com", "gitlab.com", "linkedin.com", "x.com", "twitter.com", "medium.com", "substack.com",
]);

/** Free / personal hosting where anyone can spin up an "org" site in minutes. */
const PERSONAL_HOSTING_SUFFIXES = [
  "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "web.app",
  "firebaseapp.com", "carrd.co", "notion.site", "webflow.io", "framer.website",
  "framer.app", "wixsite.com", "squarespace.com", "replit.app", "glitch.me", "onrender.com",
];

/** Generic platforms: linking to them is neither third-party proof nor a backlink. */
const NEUTRAL_HOSTS = new Set([
  "fonts.googleapis.com", "fonts.gstatic.com", "googletagmanager.com", "google-analytics.com",
  "cdn.jsdelivr.net", "unpkg.com", "cloudflare.com", "w3.org", "schema.org",
]);

const MIN_HANDLE_LENGTH = 3;

const normHost = (host: string): string => host.toLowerCase().replace(/^www\./, "");
const normHandle = (h: string): string => h.trim().replace(/^@/, "").toLowerCase();

function hostMatches(host: string, suffix: string): boolean {
  return host === suffix || host.endsWith(`.${suffix}`);
}

/** URL is under the candidate's control: handle in hostname or as a path segment (github.com/{h}, x.com/{h}, linkedin.com/in/{h}). */
function ownedByCandidate(url: URL, handles: string[]): string | null {
  const host = normHost(url.hostname);
  const hostLabels = host.split(".").flatMap((l) => [l, l.replace(/-/g, "")]);
  const segments = url.pathname.split("/").filter(Boolean).map((s) => s.toLowerCase());
  for (const h of handles) {
    const compact = h.replace(/[-_.]/g, "");
    if (hostLabels.some((l) => l === h || l === compact)) return h;
    if (segments.slice(0, 2).some((s) => s === h || s === `@${h}`)) return h;
  }
  return null;
}

/**
 * @param anchorUrl       The org/company/project site the candidate claims (e.g. "Founder @ acme.ai").
 * @param fetchedUrls     Outbound links extracted from the anchor site (e.g. via Keenable Fetch).
 * @param candidateHandles The candidate's usernames (GitHub, X, LinkedIn slug, personal domain label).
 */
export function analyzeLinkGraph(
  anchorUrl: string | undefined,
  fetchedUrls: string[],
  candidateHandles: string[],
): LinkGraphResult {
  const notes: string[] = [];
  const anchor = parseHttpUrl(anchorUrl);
  if (!anchor) {
    notes.push(anchorUrl ? `Anchor URL "${anchorUrl}" is not a valid http(s) URL — link graph not evaluated.` : "No anchor URL supplied — link graph not evaluated.");
    return { circularShellRisk: false, oneWayLinkRisk: false, paidPrRisk: false, notes };
  }

  const anchorHost = normHost(anchor.hostname);
  if (PLATFORM_ROOT_HOSTS.has(anchorHost) && anchor.pathname.replace(/\/+$/, "") === "") {
    notes.push(`Anchor is the ${anchorHost} homepage, not a profile — link graph not evaluated (neutral, not a negative signal).`);
    return { circularShellRisk: false, oneWayLinkRisk: false, paidPrRisk: false, notes };
  }

  const handles = [...new Set(candidateHandles.map(normHandle))].filter((h) => h.length >= MIN_HANDLE_LENGTH);
  if (!handles.length) notes.push("No usable candidate handles (≥3 chars) supplied — ownership checks limited.");

  const anchorOwner = ownedByCandidate(anchor, handles);
  const personalHost = PERSONAL_HOSTING_SUFFIXES.find((s) => hostMatches(anchorHost, s));
  const prWire = PAID_PR_WIRE_SUFFIXES.find((s) => hostMatches(anchorHost, s));
  const paidPrRisk = prWire !== undefined;

  if (anchorOwner) notes.push(`Anchor site ${anchorHost} contains the candidate's handle "${anchorOwner}" — likely self-published.`);
  if (personalHost) notes.push(`Anchor site is on free personal hosting (*.${personalHost}).`);
  if (prWire) {
    notes.push(`Anchor is a paid press-release wire (${prWire}). Content is supplied and paid for by the issuer — treat as self-reported, not independent proof.`);
  }

  const external: URL[] = [];
  let invalid = 0;
  for (const raw of fetchedUrls) {
    const url = parseHttpUrl(raw);
    if (!url) { invalid++; continue; }
    const host = normHost(url.hostname);
    if (host === anchorHost || [...NEUTRAL_HOSTS].some((n) => hostMatches(host, n))) continue;
    external.push(url);
  }
  if (invalid) notes.push(`${invalid} fetched URL(s) ignored (not valid http/https).`);

  const backlinks = external.filter((u) => ownedByCandidate(u, handles) !== null);
  const thirdParty = external.filter((u) => ownedByCandidate(u, handles) === null);
  const thirdPartyHosts = [...new Set(thirdParty.map((u) => normHost(u.hostname)))];

  // Circular: the "org" only points back at the candidate, or is the candidate's own site with no independent links.
  const closedLoop = backlinks.length > 0 && thirdParty.length === 0;
  const selfPublished = anchorOwner !== null || personalHost !== undefined || paidPrRisk;
  const circularShellRisk = closedLoop || (selfPublished && fetchedUrls.length > 0 && thirdParty.length === 0);
  if (closedLoop) {
    notes.push(`All ${backlinks.length} external link(s) on ${anchorHost} point back to the candidate's own profiles — no independent third parties.`);
  } else if (circularShellRisk) {
    notes.push(`Self-published anchor with no independent third-party links.`);
  }

  // One-way: we have the anchor's outbound links, yet none of them reference the candidate.
  let oneWayLinkRisk = false;
  if (!fetchedUrls.length) {
    notes.push("No outbound links fetched from the anchor — backlink check not evaluated.");
  } else if (handles.length && backlinks.length === 0 && anchorOwner === null) {
    oneWayLinkRisk = true;
    notes.push(`${anchorHost} never links to the candidate (${handles.join(", ")}). The association is one-way — ask for a team page, press mention or commit history.`);
  }

  if (thirdPartyHosts.length) {
    notes.push(`Independent links found: ${thirdPartyHosts.slice(0, 5).join(", ")}${thirdPartyHosts.length > 5 ? "…" : ""}.`);
  }
  if (!circularShellRisk && !oneWayLinkRisk && !paidPrRisk) notes.push("No link-graph risk detected.");

  return { circularShellRisk, oneWayLinkRisk, paidPrRisk, notes };
}

/* ------------------------------------------------------------------ */
/* 4. Adapter -> ScanReport.identityWarnings (src/types/dossier.ts)    */
/* ------------------------------------------------------------------ */

export interface DetectorBundle {
  github?: GitHubProfileInspection;
  degree?: DegreeInflationResult;
  linkGraph?: LinkGraphResult;
}

/**
 * Converts deterministic detector output into the app's IdentityWarning[] so it can be
 * merged into ScanReport.identityWarnings (e.g. alongside Claude's warnings).
 * Neutral results (no_handle, not evaluated) never produce a warning.
 */
export function toIdentityWarnings({ github, degree, linkGraph }: DetectorBundle): IdentityWarning[] {
  const out: IdentityWarning[] = [];

  for (const f of github?.found ? github.flags : []) {
    out.push(
      f.code === "RECENT_ACCOUNT"
        ? { type: "ACCOUNT_AGE_MISMATCH", severity: "MEDIUM", title: "Recently created GitHub account", detail: f.detail }
        : { type: "ACCOUNT_AGE_MISMATCH", severity: "MEDIUM", title: "Mostly forked repositories", detail: f.detail },
    );
  }

  if (degree?.flagged) {
    const strong = degree.matches.find((m) => m.degreeWording);
    const first = strong ?? degree.matches[0];
    out.push({
      type: "DEGREE_INFLATION",
      severity: strong ? "HIGH" : "MEDIUM",
      title: `${first?.credentialKeyword ?? "Online course"} listed near ${first?.institution ?? "elite university"}`,
      detail: [degree.warningDetail, first?.clarification].filter(Boolean).join(" "),
    });
  }

  if (linkGraph?.paidPrRisk) {
    out.push({
      type: "PAID_AUTHORITY_ONLY",
      severity: "HIGH",
      title: "Anchor source is a paid press-release wire",
      detail: linkGraph.notes.find((n) => n.includes("press-release wire")) ?? "Anchor is a paid press-release wire (self-reported).",
    });
  }
  if (linkGraph?.circularShellRisk) {
    out.push({
      type: "PAID_AUTHORITY_ONLY",
      severity: "MEDIUM",
      title: "Self-published organisation site (circular links)",
      detail: linkGraph.notes.filter((n) => /self-published|point back|personal hosting/i.test(n)).join(" "),
    });
  }
  if (linkGraph?.oneWayLinkRisk) {
    out.push({
      type: "ONE_WAY_LINK",
      severity: "MEDIUM",
      title: "Organisation never links back to the candidate",
      detail: linkGraph.notes.find((n) => n.includes("never links")) ?? "No backlink from the claimed organisation.",
    });
  }
  return out;
}

