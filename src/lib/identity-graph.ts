// Identity graph: decide whether a piece of web evidence is really about the
// candidate, catch syndicated paid-PR copy, and flag conflicting "current" lives.
//
// Design rule: a name match alone is never evidence. A result needs at least two
// independent signals to be linked to the candidate; otherwise it is an
// AMBIGUOUS_NAMESAKE and is skipped (never merged, never penalized).

import type { IdentityWarning, ScanInput } from "@/types/dossier";

export type EvidenceSignal =
  | "EXACT_HANDLE"
  | "ANCHOR_DOMAIN"
  | "COMPANY_MATCH"
  | "PROJECT_MATCH"
  | "DATE_MATCH";

export interface EvidenceCandidate {
  url: string;
  title: string;
  snippet: string;
}

export interface EvidenceSignalScore {
  signals: EvidenceSignal[];
  score: number;
  status: "LINKED" | "AMBIGUOUS_NAMESAKE";
  /** Project names / years that matched, for showing the user why. */
  matchedTerms: string[];
}

/** Platforms where the host alone says nothing about identity: require the same first path segment. */
const SHARED_HOSTS = new Set([
  "github.com",
  "gitlab.com",
  "linkedin.com",
  "x.com",
  "twitter.com",
  "medium.com",
  "youtube.com",
  "instagram.com",
  "facebook.com",
  "huggingface.co",
  "substack.com",
  "dev.to",
  "producthunt.com",
]);

const COMPANY_SUFFIXES =
  /\b(inc|inc\.|ltd|llc|oy|oyj|ab|gmbh|corp|corporation|company|co|technologies|labs?|ai|plc)\b\.?/gi;

const PROJECT_STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "into", "over", "built", "building", "created", "creator",
  "founded", "founder", "co", "senior", "staff", "engineer", "software", "previously", "now",
  "active", "open", "source", "named", "won", "grand", "prize", "graduate", "computer", "science",
  "january", "february", "march", "april", "may", "june", "july", "august", "september",
  "october", "november", "december", "fortune", "enterprise", "internal", "public", "github",
  "available", "scaled", "led", "users", "clients", "years", "year", "team", "press", "release",
]);

function host(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function firstPathSegment(url: string): string {
  try {
    return new URL(url).pathname.split("/").filter(Boolean)[0]?.toLowerCase() ?? "";
  } catch {
    return "";
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsWord(haystack: string, needle: string): boolean {
  if (!needle) return false;
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(needle.toLowerCase())}([^a-z0-9]|$)`, "i").test(haystack);
}

function normalizeCompany(company: string): string {
  return company
    .replace(/\(.*?\)/g, " ")
    .replace(COMPANY_SUFFIXES, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Capitalised multi-letter terms from the bio (Terraform, Ghostty, QuickDeploy…), minus the person's own name. */
export function extractProjectTerms(input: ScanInput): string[] {
  const text = `${input.bioText ?? ""} ${input.pdfText ?? ""}`;
  const nameParts = new Set(
    input.name
      .replace(/\(.*?\)/g, " ")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean)
  );
  const companyNorm = normalizeCompany(input.companyOrOrg ?? "").toLowerCase();
  const terms = new Set<string>();
  const re = /\b[A-Z][A-Za-z0-9]*[A-Za-z0-9](?:[A-Z][a-z0-9]+)*\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const term = m[0];
    const lower = term.toLowerCase();
    if (term.length < 4) continue;
    if (PROJECT_STOPWORDS.has(lower) || nameParts.has(lower)) continue;
    if (companyNorm && companyNorm.split(" ").includes(lower)) continue;
    terms.add(term);
  }
  return Array.from(terms);
}

function extractYears(text: string): string[] {
  return Array.from(new Set(text.match(/\b(19[89]\d|20\d{2})\b/g) ?? []));
}

export function scoreEvidenceSignals(input: ScanInput, item: EvidenceCandidate): EvidenceSignalScore {
  const signals = new Set<EvidenceSignal>();
  const matchedTerms: string[] = [];
  const itemText = `${item.title} ${item.snippet}`;
  const itemHost = host(item.url);
  const itemSeg = firstPathSegment(item.url);

  // EXACT_HANDLE: the handle as a whole token in the URL path or the text.
  const handle = (input.handle ?? "").trim().replace(/^@/, "").toLowerCase();
  if (handle) {
    let path = "";
    try {
      path = new URL(item.url).pathname.toLowerCase();
    } catch {
      path = "";
    }
    if (path.split("/").includes(handle) || containsWord(itemText, handle) || containsWord(itemText, `@${handle}`)) {
      signals.add("EXACT_HANDLE");
    }
  }

  // ANCHOR_DOMAIN: same site as the candidate's anchor (same account on shared platforms).
  if (input.anchorUrl) {
    const anchorHost = host(input.anchorUrl);
    if (anchorHost && anchorHost === itemHost) {
      if (!SHARED_HOSTS.has(anchorHost) || (itemSeg && itemSeg === firstPathSegment(input.anchorUrl))) {
        signals.add("ANCHOR_DOMAIN");
      }
    }
  }

  // COMPANY_MATCH: the employer/org named in the result.
  const company = normalizeCompany(input.companyOrOrg ?? "");
  if (company.length >= 3 && containsWord(itemText, company)) {
    signals.add("COMPANY_MATCH");
  }

  // PROJECT_MATCH: a project/product named in the bio appears in the result.
  for (const term of extractProjectTerms(input)) {
    if (containsWord(itemText, term)) {
      signals.add("PROJECT_MATCH");
      matchedTerms.push(term);
    }
  }

  // DATE_MATCH: a year from the bio appears in the result (or its publication year).
  const bioYears = extractYears(`${input.bioText ?? ""} ${input.pdfText ?? ""}`);
  for (const year of bioYears) {
    if (containsWord(itemText, year)) {
      signals.add("DATE_MATCH");
      matchedTerms.push(year);
    }
  }

  const list = Array.from(signals);
  return {
    signals: list,
    score: list.length,
    status: list.length >= 2 ? "LINKED" : "AMBIGUOUS_NAMESAKE",
    matchedTerms,
  };
}

// ── Syndicated PR copy ────────────────────────────────────────────────────────

export interface SyndicationPage {
  url: string;
  title: string;
  content: string;
}

export interface SyndicationCluster {
  urls: string[];
  hosts: string[];
  /** Highest pairwise n-gram Jaccard similarity inside the cluster, 0–1. */
  score: number;
}

const SHINGLE_SIZE = 5;
const SYNDICATION_THRESHOLD = 0.5;
const MIN_WORDS = 40;

function shingles(text: string, n = SHINGLE_SIZE): Set<string> {
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const out = new Set<string>();
  for (let i = 0; i + n <= words.length; i++) out.add(words.slice(i, i + n).join(" "));
  return out;
}

function setJaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  small.forEach((s) => {
    if (large.has(s)) inter++;
  });
  return inter / (a.size + b.size - inter);
}

/**
 * Finds the same press-release text republished on 2+ different sites.
 * Syndicated copy is one paid source, not many independent ones.
 */
export function detectSyndicatedPrCopy(pages: SyndicationPage[]): SyndicationCluster[] {
  const usable = pages
    .map((p) => ({ ...p, host: host(p.url), sh: shingles(`${p.title} ${p.content}`) }))
    .filter((p) => p.host && p.content.split(/\s+/).length >= MIN_WORDS);

  const parent = usable.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const best = new Map<string, number>();

  for (let i = 0; i < usable.length; i++) {
    for (let j = i + 1; j < usable.length; j++) {
      if (usable[i].host === usable[j].host) continue;
      const sim = setJaccard(usable[i].sh, usable[j].sh);
      if (sim >= SYNDICATION_THRESHOLD) {
        const ri = find(i);
        const rj = find(j);
        if (ri !== rj) parent[rj] = ri;
        const key = `${i}-${j}`;
        best.set(key, sim);
      }
    }
  }

  const groups = new Map<number, number[]>();
  usable.forEach((_, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), i]);
  });

  const clusters: SyndicationCluster[] = [];
  groups.forEach((members) => {
    const hosts = Array.from(new Set(members.map((i) => usable[i].host)));
    if (hosts.length < 2) return;
    let score = 0;
    for (const a of members) {
      for (const b of members) {
        const s = best.get(`${Math.min(a, b)}-${Math.max(a, b)}`);
        if (s !== undefined && s > score) score = s;
      }
    }
    clusters.push({ urls: members.map((i) => usable[i].url), hosts, score: Math.round(score * 100) / 100 });
  });

  return clusters.sort((a, b) => b.score - a.score);
}

// ── Two active lives ──────────────────────────────────────────────────────────

export interface LifePage {
  url: string;
  content: string;
}

interface CurrentRole {
  employer: string;
  url: string;
}

const CURRENT_ROLE_PATTERNS: RegExp[] = [
  /\bcurrently\s+(?:works?|working|employed|serves?|serving)?\s*(?:as\s+[^.,;]{2,60}?\s+)?at\s+([A-Z][\w&.\- ]{1,40}?)(?=[.,;\n]|\s+(?:in|where|since|and)\b|$)/g,
  /\b(?:is|is now)\s+(?:a|an|the)\s+[^.,;]{2,60}?\s+at\s+([A-Z][\w&.\- ]{1,40}?)(?=[.,;\n]|\s+(?:in|where|since|and)\b|$)/g,
  /\b(?:CEO|CTO|COO|founder|co-founder|engineer|developer|director|head|lead|manager|scientist)\b[^.,;\n]{0,40}?\bat\s+([A-Z][\w&.\- ]{1,40}?)\s*(?:\(|,|\s)\s*(?:present|current|now)\b/gi,
];

function normEmployer(name: string): string {
  return normalizeCompany(name).toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
}

function extractCurrentRoles(page: LifePage): CurrentRole[] {
  const roles: CurrentRole[] = [];
  for (const pattern of CURRENT_ROLE_PATTERNS) {
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(page.content)) !== null) {
      const employer = m[1]?.trim();
      if (employer && normEmployer(employer).length >= 2) roles.push({ employer, url: page.url });
    }
  }
  return roles;
}

/**
 * Flags pages that put the same person in two different current jobs at once.
 * Only pass pages already LINKED by scoreEvidenceSignals: otherwise a namesake's
 * page would create a false conflict.
 */
export function detectTwoActiveLives(pages: LifePage[], claimedCompany?: string): IdentityWarning[] {
  const byEmployer = new Map<string, { display: string; urls: Set<string> }>();
  for (const page of pages) {
    for (const role of extractCurrentRoles(page)) {
      const key = normEmployer(role.employer);
      const entry = byEmployer.get(key) ?? { display: role.employer, urls: new Set<string>() };
      entry.urls.add(role.url);
      byEmployer.set(key, entry);
    }
  }

  const claimedKey = claimedCompany ? normEmployer(claimedCompany) : "";
  const isClaimed = (key: string) => !!claimedKey && (key === claimedKey || key.includes(claimedKey) || claimedKey.includes(key));
  const conflicting = Array.from(byEmployer.entries()).filter(([key]) => !isClaimed(key));

  // With a claimed company: any other current employer conflicts.
  // Without one: we need at least two different current employers.
  if (conflicting.length === 0) return [];
  if (!claimedKey && byEmployer.size < 2) return [];

  const sourceCount = new Set(conflicting.flatMap(([, v]) => Array.from(v.urls))).size;
  const severity: IdentityWarning["severity"] = sourceCount >= 2 ? "HIGH" : "MEDIUM";
  const others = conflicting.map(([, v]) => v.display).join(", ");

  return [
    {
      type: "TWO_ACTIVE_LIVES",
      severity,
      title: claimedCompany
        ? `Current role conflict: claims ${claimedCompany}, sources say ${others}`
        : `Multiple current employers found: ${Array.from(byEmployer.values()).map((v) => v.display).join(", ")}`,
      detail:
        `${sourceCount} linked source(s) describe a current role elsewhere ` +
        `(${conflicting.flatMap(([, v]) => Array.from(v.urls)).slice(0, 3).join(", ")}). ` +
        `This can be a stale page or a side role. Ask the candidate, don't assume deception.`,
    },
  ];
}
