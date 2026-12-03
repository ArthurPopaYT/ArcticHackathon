// Deterministic timeline audit. No network, no LLM: plain date arithmetic.
//
// (a) Anachronistic tech claims: "6 years of GPT-4 experience" or "Kubernetes
//     since 2011" are impossible, whoever the candidate is.
// (b) Claims dated before independent anchor dates (PRH registration, domain
//     creation, first Wayback capture, account creation).
// (c) Overlapping C-suite roles at different companies.
//
// Built for zero false LARP flags on honest people:
// - Every tech gets an "earliest possible" date, one year before its public
//   release by default, so beta testers and insiders are never flagged.
// - When a date is vague, it is read in the candidate's favour: "since 2014"
//   counts as December 2014, a range ending "2016" counts as January 2016.
// - Only HIGH findings count as a LARP flag. HIGH is reserved for deterministic
//   impossibilities and registry contradictions; everything softer is MEDIUM
//   ("ask about this in the interview").

import { normalizeCompanyName } from "./corporate-registries";

export interface TimelineClaimInput {
  id: string;
  text: string;
  /** "2019", "2019-05", "2019-05-12", "May 2019", or a range like "Oct 2020 - Present". */
  claimedDate?: string;
}

export type TimelineFindingType = "ANACHRONISTIC_TECH" | "PREDATES_ANCHOR" | "C_SUITE_OVERLAP";
export type TimelineSeverity = "HIGH" | "MEDIUM";

export interface TimelineFinding {
  type: TimelineFindingType;
  severity: TimelineSeverity;
  claimIds: string[];
  title: string;
  detail: string;
  tech?: string;
  publicRelease?: string;
  earliestPossible?: string;
  claimedStart?: string;
  anchorKey?: string;
  anchorDate?: string;
  gapMonths?: number;
}

export interface TimelineAuditResult {
  findings: TimelineFinding[];
  /** True when at least one HIGH finding exists. */
  larpFlag: boolean;
  counts: { anachronisms: number; anchorMismatches: number; overlaps: number; high: number; medium: number };
  claimsChecked: number;
  techMentions: Array<{ claimId: string; tech: string }>;
  techTableSize: number;
  referenceDate: string;
  summary: string;
}

export interface TimelineAuditOptions {
  /** Reference "today". Defaults to new Date(). */
  now?: Date;
  /** Months a claim may precede an anchor before it is reported. Default 12. */
  anchorGraceMonths?: number;
  /** Minimum overlap of two C-suite roles, in months. Default 6. */
  minOverlapMonths?: number;
}

// ───────────────────────────── Tech release table ─────────────────────────────

export interface TechRelease {
  name: string;
  pattern: RegExp;
  /** First public release, "YYYY-MM". */
  publicRelease: string;
  /** Earliest date anyone outside a tiny core team could have used it. Default: release − 12 months. */
  earliestPossible?: string;
  note?: string;
}

const t = (name: string, pattern: RegExp, publicRelease: string, earliestPossible?: string, note?: string): TechRelease => ({
  name,
  pattern,
  publicRelease,
  earliestPossible,
  note,
});

/** Public release dates, checked against vendor announcements. */
export const TECH_RELEASES: TechRelease[] = [
  // AI models and tools
  t("ChatGPT", /\bChatGPT\b/i, "2022-11"),
  t("GPT-3", /\bGPT[- ]?3(?![.\d])/i, "2020-06", undefined, "OpenAI API beta"),
  t("GPT-3.5", /\bGPT[- ]?3\.5\b/i, "2022-11"),
  t("GPT-4", /\bGPT[- ]?4(?![o\d.])(?:\s*Turbo)?/i, "2023-03", undefined, "red-team access from Aug 2022"),
  t("GPT-4o", /\bGPT[- ]?4o\b/i, "2024-05"),
  t("OpenAI API", /\bOpenAI(?:['’]s)?\s+API\b/i, "2020-06"),
  // Not "Claude 3" (own entry) and not a person called Claude ("Claude Dupont"), but yes to "Claude Sonnet".
  t("Claude", /\bClaude\b(?![- ]?\d)(?!\s+(?!Sonnet|Opus|Haiku|Instant)[A-Z][a-z])/, "2023-03"),
  t("Claude 3", /\bClaude[- ]?3(?![.\d])/i, "2024-03"),
  t("Claude 3.5", /\bClaude[- ]?3\.5\b/i, "2024-06"),
  t("Claude Code", /\bClaude Code\b/i, "2025-02"),
  t("Google Gemini", /\b(?:Google\s+Gemini|Gemini\s+(?:API|Pro|Ultra|Flash|Nano|models?))\b/i, "2023-12"),
  t("Llama", /\b(?:LLaMA|Llama)(?:[- ]?[234](?:\.\d)?)?\b/, "2023-02"),
  t("LlamaIndex", /\b(?:LlamaIndex|GPT Index)\b/i, "2022-11"),
  t("LangChain", /\bLangChain\b/i, "2022-10"),
  t("Mistral models", /\bMistral(?:\s+AI|\s+7B)?\b/, "2023-09"),
  t("Stable Diffusion", /\bStable Diffusion\b/i, "2022-08"),
  t("Midjourney", /\bMid[- ]?journey\b/i, "2022-07"),
  t("DALL-E", /\bDALL[-·∙ ]?E\b/i, "2021-01"),
  t("Whisper", /\b(?:OpenAI\s+Whisper|Whisper\s+(?:API|model|ASR))\b/i, "2022-09"),
  t("GitHub Copilot", /\b(?:GitHub\s+)?Copilot\b/, "2021-06"),
  t("Cursor", /\bCursor\s+(?:IDE|AI|editor)\b/i, "2023-03"),
  t("Hugging Face", /\bHugging\s?Face(?:\s+Transformers)?\b/i, "2018-11", "2016-01", "company 2016, transformers library Nov 2018"),
  t("BERT", /\bBERT\b/, "2018-10"),
  // ML frameworks
  t("TensorFlow", /\bTensorFlow\b/i, "2015-11"),
  t("PyTorch", /\bPyTorch\b/i, "2017-01", "2016-01", "public beta Jan 2017, developed during 2016"),
  t("Keras", /\bKeras\b/i, "2015-03"),
  // Infrastructure
  t("Kubernetes", /\b(?:Kubernetes|K8s)\b/i, "2014-06"),
  t("Docker", /\bDocker\b/i, "2013-03"),
  t("Terraform", /\bTerraform\b/i, "2014-07"),
  t("AWS Lambda", /\bAWS\s+Lambda\b/i, "2014-11"),
  t("GitHub Actions", /\bGitHub Actions\b/i, "2019-11", "2018-10", "beta from Oct 2018"),
  t("Ansible", /\bAnsible\b/i, "2012-02"),
  t("Grafana", /\bGrafana\b/i, "2014-01"),
  t("Apache Kafka", /\b(?:Apache\s+)?Kafka\b/, "2011-01", "2010-01", "LinkedIn-internal from 2010"),
  t("Apache Spark", /\b(?:Apache\s+Spark|PySpark|Spark\s+(?:SQL|Streaming|MLlib))\b/i, "2010-06", "2009-01", "UC Berkeley AMPLab from 2009"),
  t("Hadoop", /\bHadoop\b/i, "2006-04"),
  t("MongoDB", /\bMongoDB\b/i, "2009-02"),
  t("Redis", /\bRedis\b/i, "2009-05"),
  t("Supabase", /\bSupabase\b/i, "2020-05"),
  // Languages and runtimes
  t("Rust", /\bRust\b(?!\s+Belt)/, "2015-05", "2010-07", "Rust 1.0 May 2015; public pre-1.0 releases since 2010"),
  t("Go", /\b(?:Golang|Go(?=\s+(?:language|lang|programming|developer|engineer|backend|services?|microservices?|code|modules?|experience|development)\b))\b/, "2009-11", "2007-09", "Google-internal from Sept 2007"),
  t("Swift", /\bSwift\b(?!UI)/, "2014-06", "2010-07", "Apple-internal from 2010"),
  t("Kotlin", /\bKotlin\b/i, "2011-07"),
  t("TypeScript", /\bTypeScript\b/i, "2012-10"),
  t("Node.js", /\bNode(?:\.js|JS)\b/i, "2009-05"),
  t("Deno", /\bDeno\b/, "2018-06"),
  t("Bun", /\bBun(?:\.js|\s+runtime)\b/i, "2022-07"),
  t("Python 3", /\bPython\s?3(?:\.\d+)?\b/i, "2008-12"),
  t("Solidity", /\bSolidity\b/, "2015-07", "2014-08", "proposed Aug 2014"),
  t("WebAssembly", /\b(?:WebAssembly|Wasm|WASM)\b/, "2017-03", "2015-06", "announced June 2015"),
  // Web and mobile frameworks
  t("React", /\bReact(?:\.js|JS)?\b(?!\s+Native)/, "2013-05", "2011-01", "Facebook-internal from 2011"),
  t("React Native", /\bReact Native\b/i, "2015-03"),
  t("Vue.js", /\bVue(?:\.js|JS)?\b/, "2014-02"),
  t("Angular", /\bAngular(?:JS|\.js)?\b/, "2010-10"),
  t("Next.js", /\bNext\.?js\b/i, "2016-10"),
  t("Next.js App Router", /\b(?:Next\.?js\s+(?:13\+?\s+)?)?App Router\b/i, "2023-05", "2022-10", "beta in Next.js 13, Oct 2022"),
  t("Svelte", /\bSvelte(?:Kit)?\b/i, "2016-11"),
  t("Tailwind CSS", /\bTailwind(?:\s?CSS)?\b/i, "2017-11"),
  t("Vite", /\bVite(?:\.js|JS)?\b/, "2020-04"),
  t("GraphQL", /\bGraphQL\b/i, "2015-07", "2012-01", "Facebook-internal from 2012"),
  t("FastAPI", /\bFastAPI\b/i, "2018-12"),
  t("Electron", /\b(?:Electron(?:\.js|JS)|Electron\s+(?:apps?|framework|desktop))\b/, "2014-05", "2013-01", "GitHub-internal as atom-shell from 2013"),
  t("Flutter", /\bFlutter\b/i, "2017-05"),
  t("SwiftUI", /\bSwiftUI\b/, "2019-06"),
  t("Jetpack Compose", /\bJetpack Compose\b/i, "2019-05"),
  t("Android", /\bAndroid\b/i, "2008-09", "2005-08", "Google acquired Android Inc. in Aug 2005"),
  // Platforms
  t("Git", /\bGit\b/, "2005-04"),
  t("GitHub", /\bGitHub\b/i, "2008-04", "2007-10"),
  t("Figma", /\bFigma\b/i, "2016-09", "2015-12", "closed beta Dec 2015"),
  t("Bitcoin", /\bBitcoin\b/i, "2009-01", "2008-10", "white paper Oct 2008"),
  t("Ethereum", /\bEthereum\b/i, "2015-07", "2014-01", "white paper and presale 2014"),
];

// ───────────────────────────── Date helpers ─────────────────────────────

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const YEAR_RE = "(?:19|20)\\d{2}";
const PRESENT_RE = "(?:present|now|current|today|ongoing)";

/** Month index: year * 12 + (month − 1). `exact` is false when only the year is known. */
interface MonthPoint {
  ym: number;
  exact: boolean;
}

const ymToString = (ym: number): string => `${Math.floor(ym / 12)}-${String((ym % 12) + 1).padStart(2, "0")}`;
const releaseToYm = (s: string): number => {
  const [y, m] = s.split("-").map(Number);
  return y * 12 + ((m || 1) - 1);
};
const earliestYm = (tech: TechRelease): number =>
  tech.earliestPossible ? releaseToYm(tech.earliestPossible) : releaseToYm(tech.publicRelease) - 12;

function parsePoint(raw: string, nowYm: number): MonthPoint | null {
  const s = raw.trim().toLowerCase();
  if (new RegExp(`^${PRESENT_RE}$`, "i").test(s)) return { ym: nowYm, exact: true };
  let m = /^((?:19|20)\d{2})-(\d{1,2})(?:-(\d{1,2}))?/.exec(s);
  // LLM extractors write "2012-01-01" when only the year is known: read it as year-only.
  if (m && m[2] === "01" && m[3] === "01") return { ym: Number(m[1]) * 12, exact: false };
  if (m) return { ym: Number(m[1]) * 12 + Number(m[2]) - 1, exact: true };
  m = new RegExp(`^(${MONTH_RE})\\.?\\s+(${YEAR_RE})$`, "i").exec(raw.trim());
  if (m) return { ym: Number(m[2]) * 12 + MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), exact: true };
  m = new RegExp(`^(?:(?:early|mid|late)[-\\s]+)?(${YEAR_RE})$`, "i").exec(raw.trim());
  if (m) return { ym: Number(m[1]) * 12, exact: false };
  return null;
}

/** Latest month a point can mean: "2014" → Dec 2014. Used for "started at" comparisons. */
const latest = (p: MonthPoint): number => (p.exact ? p.ym : p.ym + 11);

interface DateRange {
  start: MonthPoint;
  end?: MonthPoint;
  endIsPresent: boolean;
}

function parseRange(raw: string | undefined, nowYm: number): DateRange | null {
  if (!raw) return null;
  const cleaned = raw.replace(/\(.*?\)/g, " ").trim();
  const parts = cleaned.split(/\s*(?:[-–—]|\bto\b|\buntil\b)\s*(?=[A-Za-z]|\d{4})/i).filter(Boolean);
  // "2019-05-12" would split on "-": only treat as a range if both sides parse as points.
  if (parts.length === 2) {
    const start = parsePoint(parts[0], nowYm);
    const end = parsePoint(parts[1], nowYm);
    if (start && end) return { start, end, endIsPresent: new RegExp(`^${PRESENT_RE}$`, "i").test(parts[1].trim()) };
  }
  const single = parsePoint(cleaned, nowYm);
  return single ? { start: single, endIsPresent: false } : null;
}

// ───────────────────────────── Tech mentions ─────────────────────────────

interface Mention {
  tech: TechRelease;
  index: number;
  end: number;
}

export function findTechMentions(text: string): Array<{ tech: string; index: number; match: string }> {
  return collectMentions(text).map((m) => ({ tech: m.tech.name, index: m.index, match: text.slice(m.index, m.end) }));
}

function collectMentions(text: string): Mention[] {
  const all: Mention[] = [];
  for (const tech of TECH_RELEASES) {
    const flags = tech.pattern.flags.includes("g") ? tech.pattern.flags : `${tech.pattern.flags}g`;
    const re = new RegExp(tech.pattern.source, flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      all.push({ tech, index: m.index, end: m.index + m[0].length });
    }
  }
  // Drop a mention that sits inside a longer one ("Claude" inside "Claude 3.5").
  return all
    .filter((a) => !all.some((b) => b !== a && b.index <= a.index && b.end >= a.end && b.end - b.index > a.end - a.index))
    .sort((a, b) => a.index - b.index);
}

const LINK_WORDS = new Set(
  "of experience expertise hands-on hands on production professional professionally commercial industry working work with in using building developing deploying running shipping writing the a an deep solid strong programming coding engineering development as daily user power expert developer engineer admin administrator architect specialist practitioner contributor maintainer".split(" ")
);
const onlyLinkWords = (s: string): boolean =>
  s
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[\s,]+/)
    .filter(Boolean)
    .every((w) => LINK_WORDS.has(w));

const EVENT_CLAIM = /\b(built|shipped|launched|deployed|released|published|won|created|presented|wrote|trained|fine-tuned|open-sourced|demoed)\b/i;
const ONGOING = /\b(since|present|current(?:ly)?|ongoing|now|today|until|through)\b|(?:19|20)\d{2}\s*[-–—]/i;

/** Words that break the link between a year and a tech ("in 2011 I joined X, which later adopted K8s"). */
const BLOCKERS = /\b(later|became|become|eventually|subsequently|afterwards|then|now|today|currently|joined|hired|graduated|founded|which|who|where|whose|before|prior|precursor|predecessor|until|than|previously|formerly|earlier)\b/i;

interface TechDateLink {
  kind: "DURATION" | "START" | "RANGE_END";
  years?: number;
  point?: MonthPoint;
  evidence: string;
}

function linkDates(text: string, m: Mention, mentions: Mention[], nowYm: number): TechDateLink[] {
  const links: TechDateLink[] = [];
  const before = text.slice(Math.max(0, m.index - 90), m.index);
  const after = text.slice(m.end, m.end + 90);
  const otherTechBetween = (from: number, to: number) => mentions.some((o) => o !== m && o.index >= from && o.end <= to);

  // "6 years of GPT-4", "6+ years' experience with Kubernetes"
  const durBefore = /(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)['’]?((?:[\s,]+[A-Za-z][A-Za-z'’-]*)*?)[\s,]*$/i.exec(before);
  if (durBefore && onlyLinkWords(durBefore[2])) {
    links.push({ kind: "DURATION", years: Number(durBefore[1]), evidence: `${durBefore[0].trim()} ${text.slice(m.index, m.end)}` });
  }
  // "Kubernetes for 12 years", "Kubernetes experience of 8 years", "Kubernetes (8 yrs)"
  const durAfter =
    /^((?:[\s,]+[A-Za-z][A-Za-z'’-]*){0,4}?)\s+(?:for|of)\s+(?:over\s+|more\s+than\s+|almost\s+|nearly\s+|about\s+)?(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b/i.exec(after) ??
    /^()\s*\(\s*(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\s*\)/i.exec(after);
  if (durAfter && onlyLinkWords(durAfter[1])) {
    links.push({ kind: "DURATION", years: Number(durAfter[2]), evidence: `${text.slice(m.index, m.end)}${durAfter[0]}` });
  }

  // "Kubernetes since 2011", "Kubernetes in production in 2011"
  const startAfter = new RegExp(
    `^((?:(?!\\b${YEAR_RE}\\b)[^.;:,\\n()]){0,45}?)\\b(?:since|from|in|starting(?:\\s+in)?)\\s+(?:(?:early|mid|late)[-\\s]+)?((?:${MONTH_RE}\\s+)?${YEAR_RE})\\b`,
    "i"
  ).exec(after);
  if (startAfter && !BLOCKERS.test(startAfter[1]) && !otherTechBetween(m.end, m.end + startAfter[1].length)) {
    const point = parsePoint(startAfter[2], nowYm);
    if (point) links.push({ kind: "START", point, evidence: `${text.slice(m.index, m.end)}${startAfter[0]}` });
  }
  // "Since 2011 I have run Kubernetes", "In 2011 we moved to Kubernetes".
  // Only when nothing follows the tech directly, and the year does not belong to an
  // earlier tech: in "TensorFlow since 2015 and PyTorch since 2016", 2015 is TensorFlow's.
  const startBefore = links.some((l) => l.kind === "START") ? null : new RegExp(
    `\\b(?:since|from|in|starting(?:\\s+in)?)\\s+(?:(?:early|mid|late)[-\\s]+)?((?:${MONTH_RE}\\s+)?${YEAR_RE})\\b((?:(?!\\b${YEAR_RE}\\b)[^.;:,\\n()]){0,50}?)$`,
    "i"
  ).exec(before);
  const phraseStart = startBefore ? m.index - startBefore[0].length : -1;
  const yearOwnedByEarlierTech = mentions.some(
    (o) => o !== m && o.end <= phraseStart && phraseStart - o.end <= 30 && !/[.;:,\n]/.test(text.slice(o.end, phraseStart))
  );
  if (startBefore && !yearOwnedByEarlierTech && !BLOCKERS.test(startBefore[2]) && !otherTechBetween(m.index - startBefore[2].length, m.index)) {
    const point = parsePoint(startBefore[1], nowYm);
    if (point) links.push({ kind: "START", point, evidence: `${startBefore[0]}${text.slice(m.index, m.end)}` });
  }

  // "Kubernetes platform lead (2008 – 2010)": only the END matters, the tech may have come late in the role.
  if (!links.some((l) => l.kind === "START")) {
    const range = new RegExp(
      `^((?:(?!\\b${YEAR_RE}\\b)[^.;\\n]){0,60}?)\\(?\\s*((?:${MONTH_RE}\\s+)?${YEAR_RE})\\s*(?:[-–—]|to|until)\\s*(${PRESENT_RE}|(?:${MONTH_RE}\\s+)?${YEAR_RE})`,
      "i"
    ).exec(after);
    if (range && !BLOCKERS.test(range[1])) {
      const end = parsePoint(range[3], nowYm);
      if (end) links.push({ kind: "RANGE_END", point: end, evidence: `${text.slice(m.index, m.end)}${range[0]}` });
    }
  }
  return links;
}

// ───────────────────────────── Anchors ─────────────────────────────

type AnchorStrength = "REGISTRY" | "DOMAIN" | "ARCHIVE" | "ACCOUNT" | "UNKNOWN";

const ANCHOR_PREFIX: Record<string, AnchorStrength> = {
  prh: "REGISTRY",
  ytj: "REGISTRY",
  registry: "REGISTRY",
  companieshouse: "REGISTRY",
  rdap: "DOMAIN",
  domain: "DOMAIN",
  wayback: "ARCHIVE",
  archive: "ARCHIVE",
  github: "ACCOUNT",
  repo: "ACCOUNT",
  npm: "ACCOUNT",
  pypi: "ACCOUNT",
  account: "ACCOUNT",
};

const ANCHOR_SOURCE_LABEL: Record<AnchorStrength, string> = {
  REGISTRY: "registry record",
  DOMAIN: "domain registration",
  ARCHIVE: "Wayback capture",
  ACCOUNT: "account record",
  UNKNOWN: "independent record",
};

interface Anchor {
  key: string;
  strength: AnchorStrength;
  label: string;
  matchers: RegExp[];
  ym: number;
  date: string;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function buildAnchors(anchorDates: Record<string, string>, nowYm: number): Anchor[] {
  const out: Anchor[] = [];
  for (const [key, value] of Object.entries(anchorDates ?? {})) {
    const point = parsePoint(String(value).slice(0, 10), nowYm) ?? parsePoint(String(value), nowYm);
    if (!point) continue;
    const colon = key.indexOf(":");
    const prefix = colon > 0 ? key.slice(0, colon).toLowerCase() : "";
    const strength = ANCHOR_PREFIX[prefix] ?? "UNKNOWN";
    const label = (colon > 0 && ANCHOR_PREFIX[prefix] ? key.slice(colon + 1) : key).trim();
    if (label.length < 3) continue; // too short to match safely in free text

    const terms = new Set<string>([label]);
    const company = normalizeCompanyName(label);
    if (company.length >= 3) terms.add(company);
    const domain = /^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+)\.[a-z.]{2,}(?:\/.*)?$/i.exec(label);
    if (domain && domain[1].length >= 4) terms.add(domain[1]);
    const matchers = Array.from(terms).map((term) => new RegExp(`(?<![\\w.-])${escapeRe(term)}(?![\\w-])`, "i"));
    // A year-only anchor is read as January: the earliest it can mean, in the candidate's favour.
    out.push({ key, strength, label, matchers, ym: point.ym, date: String(value).slice(0, 10) });
  }
  return out;
}

const FOUNDER_WORDS = /\b(co-?)?found(?:ed|er|ing)\b|\b(?:started|launched|building|built|created|creator|bootstrapped)\b/i;

/** All dates a claim's text ties to a start: "since 2007", "joined in 2015", "(2019 – 2021)". */
function claimStartPoints(text: string, nowYm: number): Array<{ point: MonthPoint; index: number }> {
  const out: Array<{ point: MonthPoint; index: number }> = [];
  const re = new RegExp(
    `\\b(?:since|from|in|joined(?:\\s+in)?|founded(?:\\s+in)?|started(?:\\s+in)?|launched(?:\\s+in)?)\\s+(?:(?:early|mid|late)[-\\s]+)?((?:${MONTH_RE}\\s+)?${YEAR_RE})\\b`,
    "gi"
  );
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const p = parsePoint(m[1], nowYm);
    if (p) out.push({ point: p, index: m.index });
  }
  const rangeRe = new RegExp(
    `((?:${MONTH_RE}\\s+)?${YEAR_RE})\\s*(?:[-–—]|to)\\s*(?:${PRESENT_RE}|(?:${MONTH_RE}\\s+)?${YEAR_RE})`,
    "gi"
  );
  while ((m = rangeRe.exec(text)) !== null) {
    const p = parsePoint(m[1], nowYm);
    if (p) out.push({ point: p, index: m.index });
  }
  return out;
}

// ───────────────────────────── C-suite roles ─────────────────────────────

const C_SUITE = /\b(CEO|CTO|COO|CFO|CMO|CPO|CRO|CIO|CISO|CDO|Chief\s+[A-Z][A-Za-z]+\s+Officer|Managing Director)\b/;
const NOT_FULL_TIME_ROLE = /\b(advis[oe]r|advisory|board|fractional|interim|part[- ]time|emeritus|acting|consultant|mentor|investor|angel|volunteer|non-executive|honorary|EIR)\b/i;
const EXPLICIT_FULL_TIME = /\bfull[- ]time\b/i;

function roleOrg(text: string): string | undefined {
  const m = /(?:\bat|@|\bof)\s+([A-Z0-9][\w&.'’-]*(?:\s+[A-Z0-9][\w&.'’-]*){0,4})/.exec(text);
  return m ? normalizeCompanyName(m[1].replace(/\s*\(.*$/, "")) : undefined;
}

// ───────────────────────────── Main audit ─────────────────────────────

export function auditTimelineConsistency(
  claims: TimelineClaimInput[],
  anchorDates: Record<string, string> = {},
  options: TimelineAuditOptions = {}
): TimelineAuditResult {
  const now = options.now ?? new Date();
  const nowYm = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const grace = options.anchorGraceMonths ?? 12;
  const minOverlap = options.minOverlapMonths ?? 6;
  const findings: TimelineFinding[] = [];
  const techMentions: Array<{ claimId: string; tech: string }> = [];
  const safeClaims = (Array.isArray(claims) ? claims : []).filter((c) => c && typeof c.text === "string");

  // (a) Anachronistic tech claims
  for (const claim of safeClaims) {
    const mentions = collectMentions(claim.text);
    const claimRange = parseRange(claim.claimedDate, nowYm);
    const reported = new Set<string>();

    for (const m of mentions) {
      techMentions.push({ claimId: claim.id, tech: m.tech.name });
      if (reported.has(m.tech.name)) continue;
      const earliest = earliestYm(m.tech);
      const base = {
        type: "ANACHRONISTIC_TECH" as const,
        severity: "HIGH" as const,
        claimIds: [claim.id],
        tech: m.tech.name,
        publicRelease: m.tech.publicRelease,
        earliestPossible: ymToString(earliest),
      };
      const allowance = `${m.tech.name} was publicly released ${m.tech.publicRelease}${m.tech.note ? ` (${m.tech.note})` : ""}; even early access starts ${ymToString(earliest)}.`;

      for (const link of linkDates(claim.text, m, mentions, nowYm)) {
        if (link.kind === "DURATION" && link.years !== undefined) {
          const maxYears = (nowYm - earliest) / 12;
          if (link.years > maxYears + 0.5) {
            findings.push({
              ...base,
              title: `${link.years} years of ${m.tech.name} is impossible`,
              detail: `"${link.evidence}": at most ${Math.max(0, maxYears).toFixed(1)} years were possible by ${ymToString(nowYm)}. ${allowance}`,
            });
            reported.add(m.tech.name);
            break;
          }
        } else if (link.point && (link.kind === "START" || link.kind === "RANGE_END")) {
          const claimed = latest(link.point);
          if (claimed < earliest) {
            findings.push({
              ...base,
              claimedStart: ymToString(link.point.ym),
              title: link.kind === "START" ? `${m.tech.name} claimed from ${Math.floor(link.point.ym / 12)}, before it existed` : `${m.tech.name} in a role that ended before it existed`,
              detail: `"${link.evidence}". ${allowance}`,
              gapMonths: earliest - claimed,
            });
            reported.add(m.tech.name);
            break;
          }
        }
      }
      if (reported.has(m.tech.name) || !claimRange) continue;

      // claimedDate: a range must END after the tech existed. A single date often marks the start of
      // a role ("2012-01-01" for "engineer at Nokia since 2012"), so it only dates the tech when the
      // claim is a one-off event ("Shipped Stable Diffusion features") with nothing ongoing.
      const singleIsEvent = !claimRange.end && EVENT_CLAIM.test(claim.text) && !ONGOING.test(claim.text);
      const point = claimRange.endIsPresent ? undefined : claimRange.end ?? (singleIsEvent ? claimRange.start : undefined);
      if (point) {
        const claimed = latest(point);
        if (claimed < earliest) {
          findings.push({
            ...base,
            claimedStart: ymToString(point.ym),
            title: `${m.tech.name} in a claim dated ${claim.claimedDate}`,
            detail: `The claim "${claim.text}" is dated ${claim.claimedDate}, before ${m.tech.name} existed. ${allowance}`,
            gapMonths: earliest - claimed,
          });
          reported.add(m.tech.name);
        }
      }
    }
  }

  // (b) Claims dated before independent anchors
  const anchors = buildAnchors(anchorDates, nowYm);
  for (const claim of safeClaims) {
    for (const anchor of anchors) {
      const hit = anchor.matchers.map((re) => re.exec(claim.text)).find((m): m is RegExpExecArray => m !== null);
      if (!hit) continue;
      const range = parseRange(claim.claimedDate, nowYm);
      let start: MonthPoint | undefined = range?.start;
      if (!start) {
        const points = claimStartPoints(claim.text, nowYm);
        points.sort((a, b) => Math.abs(a.index - hit.index) - Math.abs(b.index - hit.index));
        start = points[0]?.point;
      }
      if (!start) continue;
      const gap = anchor.ym - latest(start);
      if (gap <= grace) continue;

      const founder = FOUNDER_WORDS.test(claim.text);
      const high = anchor.strength === "REGISTRY" && !founder && gap >= 24;
      const why: Record<AnchorStrength, string> = {
        REGISTRY: "The official register is independent evidence of when the entity legally began.",
        DOMAIN: "Domains can be registered after a project starts, so treat this as a question.",
        ARCHIVE: "The Wayback Machine crawls many sites late: not captured does not mean it did not exist.",
        ACCOUNT: "People sometimes move to a new account, so treat this as a question.",
        UNKNOWN: "Treat this as a question for the interview.",
      };
      findings.push({
        type: "PREDATES_ANCHOR",
        severity: high ? "HIGH" : "MEDIUM",
        claimIds: [claim.id],
        title: `Claim starts ${gap >= 12 ? `${(gap / 12).toFixed(1)} years` : `${gap} months`} before the first ${ANCHOR_SOURCE_LABEL[anchor.strength]} of ${anchor.label}`,
        detail: `"${claim.text}" starts ${ymToString(start.ym)}${start.exact ? "" : " (year only)"}, but ${anchor.key} dates from ${anchor.date}. ${why[anchor.strength]}${
          anchor.strength === "REGISTRY" && founder ? " Founders often work before incorporating, so this is not a LARP flag on its own." : ""
        }`,
        claimedStart: ymToString(start.ym),
        anchorKey: anchor.key,
        anchorDate: anchor.date,
        gapMonths: gap,
      });
    }
  }

  // (c) Overlapping C-suite roles at different organisations
  const roles = safeClaims
    .map((claim) => {
      if (!C_SUITE.test(claim.text) || NOT_FULL_TIME_ROLE.test(claim.text)) return null;
      let range = parseRange(claim.claimedDate, nowYm);
      // A single claimedDate gives a start but no end: only read it as "to present" when the text says so.
      if (range && !range.end && !ONGOING.test(claim.text)) range = null;
      if (!range) {
        const r = new RegExp(`((?:${MONTH_RE}\\s+)?${YEAR_RE})\\s*(?:[-–—]|to)\\s*(${PRESENT_RE}|(?:${MONTH_RE}\\s+)?${YEAR_RE})`, "i").exec(claim.text);
        if (r) range = parseRange(`${r[1]} - ${r[2]}`, nowYm);
      }
      if (!range) {
        const s = new RegExp(`\\bsince\\s+((?:${MONTH_RE}\\s+)?${YEAR_RE})`, "i").exec(claim.text);
        const p = s ? parsePoint(s[1], nowYm) : null;
        if (p) range = { start: p, endIsPresent: true };
      }
      if (!range) return null;
      // Read in the candidate's favour: start as late, end as early as the text allows.
      const start = latest(range.start);
      const end = range.endIsPresent || !range.end ? nowYm : range.end.ym;
      return { claim, org: roleOrg(claim.text) ?? `#${claim.id}`, start, end, fullTime: EXPLICIT_FULL_TIME.test(claim.text) };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null && r.end >= r.start);

  for (let i = 0; i < roles.length; i++) {
    for (let j = i + 1; j < roles.length; j++) {
      const a = roles[i];
      const b = roles[j];
      if (a.org === b.org) continue;
      const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
      if (overlap < minOverlap) continue;
      const both = a.fullTime && b.fullTime;
      findings.push({
        type: "C_SUITE_OVERLAP",
        severity: both ? "HIGH" : "MEDIUM",
        claimIds: [a.claim.id, b.claim.id],
        title: `Two C-suite roles at once for ${overlap} months`,
        detail: `"${a.claim.text}" and "${b.claim.text}" overlap from ${ymToString(Math.max(a.start, b.start))} to ${ymToString(Math.min(a.end, b.end))}.${
          both
            ? " Both are claimed as full-time, which cannot both be true."
            : " Serial founders sometimes hold two titles; ask how time was split."
        }`,
        gapMonths: overlap,
      });
    }
  }

  const count = (type: TimelineFindingType) => findings.filter((f) => f.type === type).length;
  const high = findings.filter((f) => f.severity === "HIGH").length;
  const medium = findings.length - high;
  const counts = { anachronisms: count("ANACHRONISTIC_TECH"), anchorMismatches: count("PREDATES_ANCHOR"), overlaps: count("C_SUITE_OVERLAP"), high, medium };
  const summary =
    findings.length === 0
      ? `Timeline consistent · ${safeClaims.length} claims · ${techMentions.length} tech mentions checked against ${TECH_RELEASES.length} release dates`
      : `${high} high / ${medium} review · ${counts.anachronisms} anachronism${counts.anachronisms === 1 ? "" : "s"} · ${counts.anchorMismatches} anchor mismatch${counts.anchorMismatches === 1 ? "" : "es"} · ${counts.overlaps} C-suite overlap${counts.overlaps === 1 ? "" : "s"}`;

  return {
    findings,
    larpFlag: high > 0,
    counts,
    claimsChecked: safeClaims.length,
    techMentions,
    techTableSize: TECH_RELEASES.length,
    referenceDate: ymToString(nowYm),
    summary,
  };
}
