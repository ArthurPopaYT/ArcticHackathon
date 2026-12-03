import Anthropic from "@anthropic-ai/sdk";
import { isOutOfScopeClaim } from "./claim-scope";
import type { DetectorBundle } from "./detectors";
import type {
  ScanInput,
  AtomicClaim,
  ClaimCategory,
  VerdictBucket,
  EvidenceItem,
  SkippedSource,
  IdentityWarning,
  InterviewQuestion,
  TimeMachineDiff,
  ScanSummary,
} from "@/types/dossier";
import type { SearchResultItem } from "./keenable";
import type { DomainRegistrationResult, ArxivAuthorResult, PackageCheck } from "./registry-detectors";
import type { CertInEducationRisk } from "./linkedin-parser";
import type { PrhCompanyResult, SecEdgarResult, WaybackResult } from "./corporate-registries";
import type { TimelineAuditResult } from "./timeline-engine";
import type { CommitForensicsResult } from "./commit-forensics";
import type { BuilderPlatformsResult } from "./social-forensics";

export interface ClaudeUsage {
  inputTokens: number;
  outputTokens: number;
  /** Tokens per model actually used (extraction runs on Haiku, the dossier on Sonnet; fallbacks differ). */
  byModel?: Record<string, { inputTokens: number; outputTokens: number }>;
}

function addUsage(
  acc: ClaudeUsage,
  usage?: { input_tokens?: number | null; output_tokens?: number | null } | null,
  model?: string
): void {
  const input = usage?.input_tokens ?? 0;
  const output = usage?.output_tokens ?? 0;
  acc.inputTokens += input;
  acc.outputTokens += output;
  if (model) {
    if (!acc.byModel) acc.byModel = {};
    const m = acc.byModel[model] ?? (acc.byModel[model] = { inputTokens: 0, outputTokens: 0 });
    m.inputTokens += input;
    m.outputTokens += output;
  }
}

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-6";
const CLAUDE_EXTRACT_MODEL = process.env.CLAUDE_EXTRACT_MODEL || "claude-haiku-4-5-20251001";

async function createMessageWithFallback(
  primaryModel: string,
  fallbackModel: string,
  params: Omit<Anthropic.MessageCreateParamsNonStreaming, "model" | "stream">
): Promise<Anthropic.Message> {
  try {
    return await client.messages.create({
      ...params,
      model: primaryModel,
      stream: false,
    });
  } catch (err) {
    if (primaryModel !== fallbackModel) {
      return await client.messages.create({
        ...params,
        model: fallbackModel,
        stream: false,
      });
    }
    throw err;
  }
}

// ─── Anchor Validation ────────────────────────────────────────────────────────

export function validateAnchorInput(input: ScanInput): { valid: boolean; error?: string } {
  if (!input.name?.trim()) {
    return { valid: false, error: "Name is required." };
  }
  const hasAnchor =
    !!input.anchorUrl?.trim() ||
    !!input.githubUrl?.trim() ||
    !!input.linkedinUrl?.trim() ||
    !!input.handle?.trim() ||
    !!input.companyOrOrg?.trim() ||
    !!input.bioText?.trim() ||
    !!input.pdfText?.trim();

  if (!hasAnchor) {
    return {
      valid: false,
      error:
        "At least one anchor is required (anchorUrl, handle, companyOrOrg, bioText, or pdfText). " +
        "Bare name searches are not permitted.",
    };
  }
  return { valid: true };
}

// ─── Claim Extraction Types ───────────────────────────────────────────────────

export interface ExtractedClaim {
  id: string;
  text: string;
  category: ClaimCategory;
  claimedDate?: string;
}

interface SearchQueryPlan {
  query: string;
  rationale?: string;
}

interface TimeMachineCheckPlan {
  claimId: string;
  target: string;
  query: string;
  claimedDate: string;
  asOfIso: string;
}

export interface ExtractedClaimPlan {
  claims: ExtractedClaim[];
  searchQueries: SearchQueryPlan[];
  timeMachineChecks: TimeMachineCheckPlan[];
  usage?: ClaudeUsage;
}

// ─── Dossier Evaluation Types ─────────────────────────────────────────────────

export interface FetchedPageRecord {
  url: string;
  title: string;
  content: string;
  loginGated: boolean;
  statusCode?: number;
  paidPrFlags: string[];
}

export interface TimeMachineRecord {
  claimId: string;
  target: string;
  claimedDate: string;
  asOfIso: string;
  ok: boolean;
  enabled?: boolean;
  reason?: string;
  results: SearchResultItem[];
  verdict?: "CONSISTENT" | "BACKDATED_OR_MISSING" | "RETROACTIVELY_REWRITTEN" | "UNAVAILABLE";
  auditSummary?: string;
  snapshots?: Array<{ asOfIso: string; foundInIndex: boolean; title?: string; url?: string; error?: string }>;
}

export interface DossierOutput {
  claims: AtomicClaim[];
  skippedSources: SkippedSource[];
  identityWarnings: IdentityWarning[];
  paidAuthorityDetected: boolean;
  summary: ScanSummary;
  usage?: ClaudeUsage;
}

// ─── JSON Parser Helper ───────────────────────────────────────────────────────

/** Escape literal \r, \n, \t that appear inside JSON string literals. */
function escapeControlCharsInStrings(s: string): string {
  let out = "";
  let inString = false;
  let escaped = false;
  for (const ch of s) {
    if (inString) {
      if (escaped) {
        escaped = false;
        out += ch;
        continue;
      }
      if (ch === "\\") {
        escaped = true;
        out += ch;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
      if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else out += ch;
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

function parseJsonFromClaude(raw: string): unknown {
  // Strip markdown code fences anywhere in the text
  let cleaned = (raw ?? "").replace(/```(?:json|JSON)?/g, "").trim();

  // Extract first { ... last } block
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  cleaned = cleaned.slice(start, end + 1);

  try {
    return JSON.parse(cleaned);
  } catch {
    // Second pass: escape raw control chars inside strings and drop trailing commas
    try {
      const repaired = escapeControlCharsInStrings(cleaned).replace(/,\s*([}\]])/g, "$1");
      return JSON.parse(repaired);
    } catch {
      return null;
    }
  }
}

async function parseJsonFromClaudeWithRepair(
  raw: string,
  repairContext: string,
  usageAcc?: ClaudeUsage,
  stopReason?: string | null
): Promise<unknown> {
  const first = parseJsonFromClaude(raw);
  if (first !== null) return first;

  const truncationNote =
    stopReason === "max_tokens"
      ? "\n\nThe JSON response was truncated at max_tokens. Return a COMPLETE, concise valid JSON object matching the schema (keep snippets <= 150 chars and max 3 evidence items per claim)."
      : "";

  // Retry with repair prompt
  let repairMsg: Anthropic.Message;
  try {
    repairMsg = await createMessageWithFallback(CLAUDE_EXTRACT_MODEL, CLAUDE_MODEL, {
      max_tokens: 16384,
      messages: [
        {
          role: "user",
          content:
            `The following JSON is malformed. Please return ONLY valid JSON with no explanation, no markdown fences, no extra text.${truncationNote}\n\nContext: ${repairContext}\n\nMalformed JSON:\n${raw}`,
        },
      ],
    });
  } catch {
    return null;
  }
  if (usageAcc) addUsage(usageAcc, repairMsg.usage, repairMsg.model);

  const repairText = repairMsg.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { type: "text"; text: string }).text)
    .join("");

  return parseJsonFromClaude(repairText);
}

// ─── Claim Extraction ─────────────────────────────────────────────────────────

export async function extractClaimsAndPlan(input: ScanInput): Promise<ExtractedClaimPlan> {
  const inputSummary = [
    `Name: ${input.name}`,
    input.anchorUrl ? `Anchor URL: ${input.anchorUrl}` : null,
    input.githubUrl ? `GitHub URL: ${input.githubUrl}` : null,
    input.linkedinUrl
      ? `LinkedIn URL (self-reported identity anchor ONLY — do NOT attempt to fetch linkedin.com): ${input.linkedinUrl}`
      : null,
    input.handle ? `Handle: ${input.handle}` : null,
    input.companyOrOrg ? `Company/Org: ${input.companyOrOrg}` : null,
    input.bioText ? `Bio/Claims:\n${input.bioText}` : null,
    input.pdfText ? `PDF Text (excerpt):\n${input.pdfText.slice(0, 3000)}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const systemPrompt = `You are a professional credential verification analyst. Extract atomic, verifiable claims from the provided profile information and design a targeted search plan.

Return ONLY valid JSON — no markdown, no explanation — matching exactly this schema:
{
  "claims": [
    {
      "id": "claim_1",
      "text": "<atomic claim text>",
      "category": "<WORK|STARTUP|EDUCATION|OPEN_SOURCE|PRESS|AWARD|OTHER>",
      "claimedDate": "<ISO date string or omit>"
    }
  ],
  "searchQueries": [
    { "query": "<compound search query>", "rationale": "<brief rationale>" }
  ],
  "timeMachineChecks": [
    {
      "claimId": "claim_1",
      "target": "<domain or LinkedIn URL to check>",
      "query": "<search query>",
      "claimedDate": "<ISO date>",
      "asOfIso": "<RFC 3339 with Z timezone>"
    }
  ]
}

Rules:
- Extract 3–6 atomic claims. Each claim must be a single verifiable assertion.
- PROFESSIONAL CLAIMS ONLY: never extract claims about health or medical history (illness, being a "survivor" of a disease, disability), religion, ethnicity, nationality or immigration status, sexual orientation, family or marital status, political views, or where the person lives. Never extract a claim that a profile, account or URL merely exists. These are not verified, searched or probed.
- Design up to 6 search queries. Use compound queries: "Full Name" "Company", "Full Name" "Project", site:linkedin.com/in/, site:linkedin.com/pulse/, github.com/<handle>, npm, PyPI, arXiv, Crunchbase as relevant.
- Design up to 3 timeMachineChecks only for claims with specific dates, startup launches, or domain/role launches.
- timeMachineChecks.asOfIso must be RFC 3339 with Z timezone (e.g., "2021-03-01T00:00:00Z").
- For ANY claim with category "AWARD" (hackathons, competitions, prizes, recognitions — e.g. "JunctionX Lisbon 2025", "Forbes 30 Under 30"): ALWAYS generate a dedicated search query targeting the official winners or award roster page (e.g., \`"JunctionX Lisbon 2025" winners\`, \`site:forbes.com "30 Under 30" "<Name>"\`). These queries must check the claim against the primary official list with clickable citations so unconfirmed award claims are directly verified against official sources.`;

  const response = await createMessageWithFallback(CLAUDE_EXTRACT_MODEL, CLAUDE_MODEL, {
    max_tokens: 2048,
    system: systemPrompt,
    messages: [{ role: "user", content: inputSummary }],
  });

  const rawText = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { type: "text"; text: string }).text)
    .join("");

  const usage: ClaudeUsage = { inputTokens: 0, outputTokens: 0 };
  addUsage(usage, response.usage, response.model);

  const parsed = await parseJsonFromClaudeWithRepair(rawText, "claim extraction plan", usage, response.stop_reason);

  const p = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  let claims: ExtractedClaim[] = Array.isArray(p.claims) ? (p.claims as ExtractedClaim[]) : [];
  let searchQueries: SearchQueryPlan[] = Array.isArray(p.searchQueries) ? (p.searchQueries as SearchQueryPlan[]) : [];
  let timeMachineChecks: TimeMachineCheckPlan[] = Array.isArray(p.timeMachineChecks)
    ? (p.timeMachineChecks as TimeMachineCheckPlan[])
    : [];

  // Enforce scope: no special-category data, residence or "profile exists" claims.
  const outOfScope = new Set(claims.filter((c) => isOutOfScopeClaim(c)).map((c) => c.id));
  if (outOfScope.size > 0) {
    claims = claims.filter((c) => !outOfScope.has(c.id));
    timeMachineChecks = timeMachineChecks.filter((t) => !outOfScope.has(t.claimId));
  }

  const hasAnchors = !!(input.bioText?.trim() || input.pdfText?.trim() || input.companyOrOrg?.trim() || input.anchorUrl?.trim() || input.githubUrl?.trim() || input.linkedinUrl?.trim());
  if (claims.length === 0 && hasAnchors) {
    claims = synthesizeClaimsFromInput(input, 4);
    if (searchQueries.length === 0) searchQueries = buildFallbackSearchQueries(input);
  }

  return { claims, searchQueries, timeMachineChecks, usage };
}

// ─── Deterministic Fallback Helpers ───────────────────────────────────────────

function guessCategory(text: string): ClaimCategory {
  const t = text.toLowerCase();
  if (/\b(founded|co-?founder|founder|startup|launched|ceo)\b/.test(t)) return "STARTUP";
  if (/\b(university|degree|bachelor|master|phd|b\.?sc|m\.?sc|studied|graduated|college|cs50|harvardx|mitx)\b/.test(t)) return "EDUCATION";
  if (/\b(open[- ]source|github|npm|pypi|maintainer|contributor|repo(sitory)?)\b/.test(t)) return "OPEN_SOURCE";
  if (/\b(award|winner|won|prize|hackathon|finalist|30 under 30)\b/.test(t)) return "AWARD";
  if (/\b(featured|interviewed|press|techcrunch|forbes|article)\b/.test(t)) return "PRESS";
  if (/\b(worked|engineer|developer|manager|lead|intern|at|employed|role)\b/.test(t)) return "WORK";
  return "OTHER";
}

function extractYear(text: string): string | undefined {
  const m = /\b(19[89]\d|20\d{2})\b/.exec(text);
  return m ? m[1] : undefined;
}

/** Deterministically derive atomic claims from user-supplied input. Never empty when input has anchors. */
function synthesizeClaimsFromInput(input: ScanInput, max: number): ExtractedClaim[] {
  const source = (input.bioText?.trim() || input.pdfText?.trim() || "").slice(0, 4000);
  const pieces = source
    .split(/(?<=[.!?])\s+|\n+|;\s*|\s+[•·|]\s+/)
    .map((s) => s.replace(/^[\s\-–—*•·]+/, "").trim())
    .filter((s) => s.length >= 8);

  const texts: string[] = pieces.slice(0, max);
  if (texts.length === 0 && input.companyOrOrg?.trim()) texts.push(`Worked at ${input.companyOrOrg.trim()}`);
  if (texts.length === 0 && input.anchorUrl?.trim()) texts.push(`Maintains profile at ${input.anchorUrl.trim()}`);
  if (texts.length === 0 && input.handle?.trim()) texts.push(`Maintains public profile as ${input.handle.trim()}`);

  return texts.map((text, i) => {
    const claimedDate = extractYear(text);
    return {
      id: `claim_${i + 1}`,
      text: text.slice(0, 300),
      category: guessCategory(text),
      ...(claimedDate ? { claimedDate } : {}),
    };
  });
}

function buildFallbackSearchQueries(input: ScanInput): SearchQueryPlan[] {
  const out: SearchQueryPlan[] = [];
  if (input.companyOrOrg?.trim()) {
    out.push({ query: `"${input.name}" "${input.companyOrOrg.trim()}"`, rationale: "Name + company compound (fallback)" });
  }
  if (input.handle?.trim()) {
    out.push({ query: `"${input.name}" "${input.handle.trim()}"`, rationale: "Name + handle compound (fallback)" });
  }
  if (out.length === 0 && input.anchorUrl?.trim()) {
    out.push({ query: `"${input.name}" "${input.anchorUrl.trim()}"`, rationale: "Name + anchor compound (fallback)" });
  }
  return out;
}

const STOPWORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "have", "has", "was", "were", "are", "into", "over",
  "about", "their", "they", "them", "who", "what", "when", "where", "which", "while", "also", "as", "at",
  "in", "on", "of", "to", "a", "an", "by", "or", "is", "it", "its", "be", "my", "i", "me", "our", "we",
]);

function keywords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9+#.]+/)
      .map((w) => w.replace(/^\.+|\.+$/g, ""))
      .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
  );
}

function overlapCount(a: Set<string>, text: string): number {
  const b = keywords(text);
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}

function hostOf(url: string | undefined): string {
  if (!url) return "";
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

type DossierParams = Parameters<typeof evaluateEvidenceAndBuildDossier>[0];

function buildInterviewQuestions(claim: ExtractedClaim, bucket: VerdictBucket, reason: string): InterviewQuestion[] {
  const t = claim.text.length > 120 ? `${claim.text.slice(0, 117)}...` : claim.text;
  if (bucket === "CONTRADICTED") {
    return [
      {
        claimId: claim.id,
        targetType: "CONTRADICTION_PROBE",
        question: `Public records conflict with "${t}" (${reason}). Walk me through the exact timeline and what changed.`,
        whatToListenFor: "A consistent, specific chronology that explains the discrepancy without shifting dates.",
      },
      {
        claimId: claim.id,
        targetType: "REFERENCE_CHECK",
        question: `Who can independently confirm "${t}" — a manager, co-founder, or registrar contact?`,
        whatToListenFor: "Named, reachable references with verifiable roles, not vague or unreachable contacts.",
      },
      {
        claimId: claim.id,
        targetType: "TECHNICAL_PROBE",
        question: `What concrete artifact (contract, filing, repo, transcript) would settle "${t}" today?`,
        whatToListenFor: "Willingness to share a dated primary document; hesitation or deflection is a signal.",
      },
    ];
  }
  return [
    {
      claimId: claim.id,
      targetType: "TECHNICAL_PROBE",
      question: `For "${t}", describe the hardest technical or operational problem you personally owned and how you solved it.`,
      whatToListenFor: "First-person specifics: trade-offs, numbers, tools, and failures — not team-level generalities.",
    },
    {
      claimId: claim.id,
      targetType: "REFERENCE_CHECK",
      question: `Who worked alongside you on "${t}" and could speak to your specific contribution?`,
      whatToListenFor: "Named colleagues with verifiable roles who can be contacted.",
    },
    {
      claimId: claim.id,
      targetType: "TECHNICAL_PROBE",
      question: `What measurable outcome came from "${t}", and how was it measured?`,
      whatToListenFor: "Concrete metrics with a plausible measurement method and timeframe.",
    },
  ];
}

/**
 * Builds a real, receipt-backed dossier from live collected data without Claude.
 * Used whenever the evaluation response cannot be parsed.
 */
function buildDeterministicFallbackDossier(params: DossierParams, usage?: ClaudeUsage): DossierOutput {
  const {
    input,
    fetchedPages,
    timeMachineResults,
    detectorBundle,
    registryChecks,
    forensicsAndCorporate: fc,
  } = params;
  const certRisk = params.certInEducationRisk ?? input.certInEducationRisk;

  const claims: ExtractedClaim[] = params.claims.length > 0 ? params.claims : synthesizeClaimsFromInput(input, 3);

  const skippedSources: SkippedSource[] = fetchedPages
    .filter((p) => p.loginGated)
    .map((p) => ({
      url: p.url,
      title: p.title || p.url,
      reason: "LOGIN_GATED" as const,
      detail: "Page requires login; skipped with zero penalty.",
    }));

  const openPages = fetchedPages.filter((p) => !p.loginGated && p.content?.trim());
  const anchorHost = hostOf(input.anchorUrl);
  const company = input.companyOrOrg?.trim().toLowerCase() ?? "";

  const outputClaims: AtomicClaim[] = claims.map((claim) => {
    const claimKw = keywords(claim.text);
    const claimLower = claim.text.toLowerCase();
    const relatesToCompany =
      claim.category === "STARTUP" || claim.category === "WORK" || (!!company && claimLower.includes(company));

    const evidence: EvidenceItem[] = [];

    // Fetched pages matched by keyword overlap or anchor/company
    const matchedPages = openPages
      .filter((p) => {
        const hay = `${p.title} ${p.content.slice(0, 4000)}`;
        if (overlapCount(claimKw, hay) >= 2) return true;
        if (anchorHost && hostOf(p.url) === anchorHost) return true;
        if (company && hay.toLowerCase().includes(company) && relatesToCompany) return true;
        return false;
      })
      .slice(0, 3);

    for (const p of matchedPages) {
      const paid = p.paidPrFlags.length > 0;
      evidence.push({
        url: p.url,
        title: p.title || p.url,
        snippet: p.content.slice(0, 180),
        tier: paid ? "TIER_2_SELF_OR_PAID" : "TIER_1_INDEPENDENT",
        tierReason: paid ? `Paid/PR signals: ${p.paidPrFlags.join(", ")}` : "Live fetched page matching claim keywords",
        signalsMatched: ["keyword_overlap"],
        paidPrFlags: p.paidPrFlags,
      });
    }

    const receipts: EvidenceItem[] = [];
    const addReceipt = (url: string, title: string, snippet: string, reason: string, signal: string, capturedAt?: string) => {
      if (!url || receipts.some((r) => r.url === url)) return;
      receipts.push({
        url,
        title,
        snippet: snippet.slice(0, 180),
        tier: "TIER_1_INDEPENDENT",
        tierReason: reason,
        signalsMatched: [signal],
        paidPrFlags: [],
        ...(capturedAt ? { capturedAt } : {}),
      });
    };

    const gh = detectorBundle?.github;
    if (gh?.found && gh.status === "ok" && gh.username && (claim.category === "OPEN_SOURCE" || claim.category === "WORK")) {
      addReceipt(
        `https://github.com/${gh.username}`,
        `GitHub: ${gh.username}`,
        `${gh.publicRepos} public repos (${gh.originalReposCount} original, ${gh.forkedReposCount} forks)` +
          (gh.accountAgeYears != null ? `, account age ${gh.accountAgeYears}y` : ""),
        "GitHub API profile lookup",
        "github_profile"
      );
    }

    const domain = registryChecks?.domain;
    if (domain?.status === "FOUND" && claim.category === "STARTUP") {
      addReceipt(domain.source, `RDAP: ${domain.domain}`, domain.detail, "RDAP domain registration record", "rdap_domain", domain.registeredAt);
    }

    for (const pkg of registryChecks?.packages ?? []) {
      if (pkg.status !== "FOUND") continue;
      const name = pkg.packageName.toLowerCase().replace(/^@[^/]+\//, "");
      if (claimLower.includes(name) || (claim.category === "OPEN_SOURCE" && pkg.candidateIsMaintainer)) {
        addReceipt(pkg.url, `${pkg.registry}: ${pkg.packageName}`, pkg.detail, `${pkg.registry} registry record`, "package_registry", pkg.createdAt);
      }
    }

    const arxiv = registryChecks?.arxiv;
    if (arxiv?.status === "FOUND" && arxiv.papers.length > 0) {
      const paper =
        arxiv.papers.find((pp) => overlapCount(claimKw, pp.title) >= 2) ??
        (claim.category === "OTHER" || claim.category === "EDUCATION" || /\b(paper|research|publish|arxiv)\b/.test(claimLower)
          ? arxiv.papers[0]
          : undefined);
      if (paper) addReceipt(paper.url, `arXiv: ${paper.title}`, `${paper.title} (${paper.published})`, "arXiv exact author match", "arxiv_author", paper.published);
    }

    if (fc?.prh?.status === "FOUND" && fc.prh.match && relatesToCompany) {
      const m = fc.prh.match;
      addReceipt(
        m.sourceUrl,
        `PRH/YTJ: ${m.name}`,
        `${m.name} (${m.businessId}), registered ${m.earliestRegistryDate ?? "n/a"}, ${m.active ? "active" : "inactive"}`,
        "Finnish PRH trade register",
        "prh_registry",
        m.earliestRegistryDate
      );
    }

    if (fc?.sec?.status === "FOUND" && relatesToCompany) {
      addReceipt(
        fc.sec.searchUrl,
        `SEC EDGAR: ${fc.sec.entities[0] ?? fc.sec.query}`,
        `${fc.sec.filings.length} filings; earliest ${fc.sec.earliestFilingDate ?? "n/a"}`,
        "SEC EDGAR full-text filings",
        "sec_edgar",
        fc.sec.earliestFilingDate
      );
    }

    if (fc?.wayback?.status === "FOUND" && fc.wayback.firstCapture?.snapshotUrl && (relatesToCompany || claim.category === "OTHER")) {
      addReceipt(
        fc.wayback.firstCapture.snapshotUrl,
        `Wayback first capture: ${fc.wayback.target}`,
        `First archived ${fc.wayback.firstCapture.date}`,
        "Internet Archive first capture",
        "wayback_first_capture",
        fc.wayback.firstCapture.date
      );
    }

    const allEvidence = [...receipts, ...evidence].slice(0, 3 + receipts.length);

    // ── Contradictions ──
    const reasons: string[] = [];
    if (claim.category === "EDUCATION" && detectorBundle?.degree?.flagged) {
      reasons.push(detectorBundle.degree.warningDetail ?? "Online course listed as a full degree");
    }
    if (claim.category === "EDUCATION" && certRisk?.flagged) {
      reasons.push(certRisk.items[0]?.reason ?? "Certificate listed under Education");
    }
    if (claim.category === "STARTUP" && domain?.backdatedMismatch) {
      reasons.push(`Domain registered ${domain.registeredAt ?? "later"} — after claimed start`);
    }
    const highFinding = fc?.timelineAudit?.findings.find((f) => f.severity === "HIGH" && f.claimIds.includes(claim.id));
    if (highFinding) reasons.push(`${highFinding.title}: ${highFinding.detail}`);
    const paidOnly = evidence.length > 0 && receipts.length === 0 && evidence.every((e) => e.paidPrFlags.length > 0);
    if (paidOnly) reasons.push("Only paid/PR sources support this claim");

    const contradicted = reasons.length > 0;
    const tier1 = allEvidence.filter((e) => e.tier === "TIER_1_INDEPENDENT");
    const bucket: VerdictBucket = contradicted ? "CONTRADICTED" : tier1.length > 0 ? "VERIFIED" : "PRIVATE_UNVERIFIABLE";

    // ── Time Machine diff ──
    let timeMachineDiff: TimeMachineDiff | undefined;
    if (claim.category === "STARTUP" && domain?.backdatedMismatch) {
      timeMachineDiff = {
        claimId: claim.id,
        target: domain.domain,
        claimedDate: claim.claimedDate ?? (domain.claimedStartYear ? String(domain.claimedStartYear) : ""),
        checkedAsOf: domain.registeredAt ?? "",
        foundInIndex: false,
        mismatch: true,
        summary: `RDAP shows ${domain.domain} registered ${domain.registeredAt ?? "after the claimed start"}. ${domain.detail}`.slice(0, 300),
        sourceUrl: domain.source,
      };
    } else {
      const tm = timeMachineResults.find(
        (t) => t.claimId === claim.id && (t.verdict === "BACKDATED_OR_MISSING" || t.verdict === "RETROACTIVELY_REWRITTEN")
      );
      if (tm) {
        const earliest = [...(tm.snapshots ?? [])].sort((a, b) => a.asOfIso.localeCompare(b.asOfIso))[0];
        timeMachineDiff = {
          claimId: claim.id,
          target: tm.target,
          claimedDate: tm.claimedDate,
          checkedAsOf: earliest?.asOfIso ?? tm.asOfIso,
          foundInIndex: (tm.snapshots ?? []).some((s) => s.foundInIndex),
          mismatch: true,
          summary: tm.auditSummary ?? `Time Machine verdict: ${tm.verdict}`,
        };
      }
    }

    const summary = contradicted
      ? `Contradicted: ${reasons[0]}`.slice(0, 280)
      : bucket === "VERIFIED"
        ? `Confirmed by ${tier1.length} independent receipt${tier1.length === 1 ? "" : "s"} (${tier1
            .map((e) => e.signalsMatched[0])
            .join(", ")}).`
        : "No independent public receipt found; treated as private/unverifiable with zero penalty.";

    return {
      id: claim.id,
      text: claim.text,
      category: claim.category,
      ...(claim.claimedDate ? { claimedDate: claim.claimedDate } : {}),
      bucket,
      summary,
      evidence: allEvidence,
      ...(timeMachineDiff ? { timeMachineDiff } : {}),
      paidAuthorityFlag: paidOnly,
      interviewQuestions: bucket === "VERIFIED" ? [] : buildInterviewQuestions(claim, bucket, reasons[0] ?? "no public receipt"),
    };
  });

  const identityWarnings: IdentityWarning[] = [];
  if (detectorBundle?.degree?.flagged || certRisk?.flagged) {
    identityWarnings.push({
      type: "DEGREE_INFLATION",
      severity: "HIGH",
      title: "Possible credential inflation",
      detail: detectorBundle?.degree?.warningDetail ?? certRisk?.items[0]?.reason ?? "Online course or certificate listed as a degree.",
    });
  }
  if (outputClaims.some((c) => c.paidAuthorityFlag)) {
    identityWarnings.push({
      type: "PAID_AUTHORITY_ONLY",
      severity: "MEDIUM",
      title: "Paid/PR-only authority",
      detail: "At least one claim is supported only by paid or self-published sources.",
    });
  }

  const verifiedCount = outputClaims.filter((c) => c.bucket === "VERIFIED").length;
  const privateUnverifiableCount = outputClaims.filter((c) => c.bucket === "PRIVATE_UNVERIFIABLE").length;
  const contradictedCount = outputClaims.filter((c) => c.bucket === "CONTRADICTED").length;
  const paidAuthorityCount = outputClaims.filter((c) => c.paidAuthorityFlag).length;

  const summary: ScanSummary = {
    headline: `${verifiedCount} of ${outputClaims.length} claims verified from live receipts`,
    overallNote:
      `Deterministic receipt-backed evaluation: ${contradictedCount} contradicted, ${privateUnverifiableCount} private/unverifiable (zero penalty). ` +
      `${skippedSources.length} login-gated source${skippedSources.length === 1 ? "" : "s"} skipped.`,
    totalClaims: outputClaims.length,
    verifiedCount,
    privateUnverifiableCount,
    contradictedCount,
    paidAuthorityCount,
    timelineMismatchCount: outputClaims.filter((c) => c.timeMachineDiff?.mismatch === true).length,
    loginGatedSkippedCount: skippedSources.length,
    namesakeSkippedCount: 0,
  };

  return {
    claims: outputClaims,
    skippedSources,
    identityWarnings,
    paidAuthorityDetected: paidAuthorityCount > 0,
    summary,
    ...(usage ? { usage } : {}),
  };
}

// ─── Dossier Evaluation ───────────────────────────────────────────────────────

export async function evaluateEvidenceAndBuildDossier(params: {
  input: ScanInput;
  claims: ExtractedClaim[];
  searchResults: Array<{ query: string; results: SearchResultItem[] }>;
  fetchedPages: FetchedPageRecord[];
  timeMachineResults: TimeMachineRecord[];
  detectorBundle?: DetectorBundle;
  registryChecks?: { domain?: DomainRegistrationResult; arxiv?: ArxivAuthorResult; packages?: PackageCheck[] };
  certInEducationRisk?: CertInEducationRisk;
  forensicsAndCorporate?: {
    prh?: PrhCompanyResult;
    sec?: SecEdgarResult;
    wayback?: WaybackResult;
    timelineAudit?: TimelineAuditResult;
    commitForensics?: CommitForensicsResult;
    builderPlatforms?: BuilderPlatformsResult;
  };
}): Promise<DossierOutput> {
  const {
    input,
    claims,
    searchResults,
    fetchedPages,
    timeMachineResults,
    detectorBundle,
    registryChecks,
    certInEducationRisk,
    forensicsAndCorporate,
  } = params;

  const fc = forensicsAndCorporate;
  const forensicsSummary = fc
    ? {
        prh: fc.prh
          ? {
              status: fc.prh.status,
              matchQuality: fc.prh.matchQuality,
              businessId: fc.prh.match?.businessId,
              name: fc.prh.match?.name,
              earliestRegistryDate: fc.prh.match?.earliestRegistryDate,
              active: fc.prh.match?.active,
              sourceUrl: fc.prh.match?.sourceUrl,
              note: fc.prh.note,
            }
          : undefined,
        sec: fc.sec
          ? {
              status: fc.sec.status,
              filingCount: fc.sec.filings.length,
              entityName: fc.sec.entities[0],
              formCounts: fc.sec.formCounts,
              earliestFilingDate: fc.sec.earliestFilingDate,
              searchUrl: fc.sec.searchUrl,
              note: fc.sec.note,
            }
          : undefined,
        wayback: fc.wayback
          ? {
              status: fc.wayback.status,
              target: fc.wayback.target,
              firstCapture: fc.wayback.firstCapture?.date,
              snapshotUrl: fc.wayback.firstCapture?.snapshotUrl,
              laterThanClaim: fc.wayback.laterThanClaim,
              note: fc.wayback.note,
            }
          : undefined,
        timelineAudit: fc.timelineAudit
          ? {
              larpFlag: fc.timelineAudit.larpFlag,
              summary: fc.timelineAudit.summary,
              findings: fc.timelineAudit.findings.map((f) => ({
                type: f.type,
                severity: f.severity,
                claimIds: f.claimIds,
                title: f.title,
                detail: f.detail,
              })),
            }
          : undefined,
        commitForensics: fc.commitForensics
          ? {
              status: fc.commitForensics.status,
              signals: fc.commitForensics.signals,
              monthsWithPublicActivity: fc.commitForensics.monthsWithPublicActivity,
              externalPullRequests: fc.commitForensics.externalPullRequests,
            }
          : undefined,
        builderPlatforms: fc.builderPlatforms
          ? {
              receiptCount: fc.builderPlatforms.receipts.length,
              receipts: fc.builderPlatforms.receipts.slice(0, 5).map((r) => ({
                platform: r.platform,
                title: r.title,
                url: r.url,
                attribution: r.attribution,
              })),
              platforms: fc.builderPlatforms.platforms.map((p) => ({
                platform: p.platform,
                status: p.status,
                count: p.count,
              })),
            }
          : undefined,
      }
    : undefined;

  const hasRegistryChecks =
    !!registryChecks &&
    (!!registryChecks.domain || !!registryChecks.arxiv || (registryChecks.packages?.length ?? 0) > 0);

  const deterministicDetectors = detectorBundle
    ? {
        github: detectorBundle.github
          ? {
              status: detectorBundle.github.status,
              found: detectorBundle.github.found,
              username: detectorBundle.github.username,
              accountAgeYears: detectorBundle.github.accountAgeYears,
              publicRepos: detectorBundle.github.publicRepos,
              originalReposCount: detectorBundle.github.originalReposCount,
              forkedReposCount: detectorBundle.github.forkedReposCount,
              flags: detectorBundle.github.flags,
            }
          : undefined,
        degree: detectorBundle.degree
          ? {
              flagged: detectorBundle.degree.flagged,
              warningDetail: detectorBundle.degree.warningDetail,
              matches: detectorBundle.degree.matches.map((m) => ({
                credentialKeyword: m.credentialKeyword,
                institution: m.institution,
                degreeWording: m.degreeWording,
                clarification: m.clarification,
                snippet: m.snippet,
              })),
            }
          : undefined,
        linkGraph: detectorBundle.linkGraph
          ? {
              circularShellRisk: detectorBundle.linkGraph.circularShellRisk,
              oneWayLinkRisk: detectorBundle.linkGraph.oneWayLinkRisk,
              paidPrRisk: detectorBundle.linkGraph.paidPrRisk,
              notes: detectorBundle.linkGraph.notes,
            }
          : undefined,
      }
    : undefined;

  const evidencePacket = JSON.stringify(
    {
      subject: {
        name: input.name,
        anchorUrl: input.anchorUrl,
        handle: input.handle,
        companyOrOrg: input.companyOrOrg,
      },
      ...(deterministicDetectors ? { deterministicDetectors } : {}),
      ...(hasRegistryChecks
        ? {
            registryChecks: {
              domain: registryChecks!.domain,
              arxiv: registryChecks!.arxiv
                ? {
                    name: registryChecks!.arxiv.name,
                    status: registryChecks!.arxiv.status,
                    rawHits: registryChecks!.arxiv.rawHits,
                    detail: registryChecks!.arxiv.detail,
                    source: registryChecks!.arxiv.source,
                    papers: registryChecks!.arxiv.papers.slice(0, 5).map((pp) => ({
                      arxivId: pp.arxivId,
                      title: pp.title,
                      published: pp.published,
                      authors: pp.authors.slice(0, 8),
                      url: pp.url,
                    })),
                  }
                : undefined,
              packages: registryChecks!.packages,
            },
          }
        : {}),
      ...(certInEducationRisk ? { certInEducationRisk } : {}),
      ...(forensicsSummary ? { forensicsAndCorporate: forensicsSummary } : {}),
      claims,
      searchResults: searchResults.map((s) => ({
        query: s.query,
        results: s.results.slice(0, 4).map((r) => ({
          url: r.url,
          title: r.title,
          snippet: r.snippet.slice(0, 220),
          publishedAt: r.publishedAt,
        })),
      })),
      fetchedPages: fetchedPages.map((p) => ({
        url: p.url,
        title: p.title,
        loginGated: p.loginGated,
        statusCode: p.statusCode,
        paidPrFlags: p.paidPrFlags,
        contentExcerpt: p.loginGated ? "" : p.content.slice(0, 900),
      })),
      timeMachineResults: timeMachineResults.map((t) => ({
        claimId: t.claimId,
        target: t.target,
        claimedDate: t.claimedDate,
        asOfIso: t.asOfIso,
        ok: t.ok,
        enabled: t.enabled,
        reason: t.reason,
        verdict: t.verdict,
        auditSummary: t.auditSummary,
        snapshots: t.snapshots,
        resultCount: t.results.length,
        topResults: t.results.slice(0, 3).map((r) => ({ url: r.url, title: r.title, snippet: r.snippet.slice(0, 200) })),
      })),
    }
  );

  const systemPrompt = `You are a strict credential verification analyst. Evaluate all provided evidence and return ONLY valid JSON — no markdown, no explanation.

MANDATORY RULES:
1. TWO-SIGNAL DISAMBIGUATION: Never assign a fetched page to the subject on a bare name match alone. Require ≥2 independent matching signals (employer + dates, location + role, shared handle + project). Single-signal matches → skippedSources with reason "AMBIGUOUS_NAMESAKE".
2. LOGIN-GATED NEUTRALITY: Any page with loginGated=true → skippedSources with reason "LOGIN_GATED". Zero penalty, never infer negative from gated content.
3. STRICT 3-BUCKET VERDICTS:
   - VERIFIED: Hard independent public receipts confirm the claim.
   - PRIVATE_UNVERIFIABLE: Closed-source/corporate work, offline degrees, gated pages. ZERO PENALTY. Never treat absence of public GitHub as LARPing.
   - CONTRADICTED: Active mismatches — forked repo claimed as original, dead product URL, Time Machine timeline impossibility, paid PR passed as earned editorial, CS50/HarvardX listed as a full university degree. NEVER claim definitive proof someone didn't graduate without hard evidence.
4. SOURCE TIERS: TIER_1_INDEPENDENT (independent journalism, gov, academic), TIER_2_SELF_OR_PAID (personal sites, press release wires, self-published), TIER_3_CONTRADICTED (directly contradicts claim). Use paidPrFlags to classify.
5. PAID AUTHORITY: Set paidAuthorityFlag=true on any claim whose evidence relies solely on Tier 2. Set top-level paidAuthorityDetected=true if any claim has paidAuthorityFlag=true. Set paidAuthorityDetected=true in evidence items when paid PR detected.
6. INTERVIEW QUESTIONS: Generate 2 sharp, claim-specific questions for EVERY claim classified as PRIVATE_UNVERIFIABLE or CONTRADICTED. Each question must have targetType (TECHNICAL_PROBE, REFERENCE_CHECK, or CONTRADICTION_PROBE), concise question (<= 130 chars), and concise whatToListenFor (<= 110 chars).
7. IDENTITY WARNINGS: Emit identityWarnings for TWO_ACTIVE_LIVES, ONE_WAY_LINK, ACCOUNT_AGE_MISMATCH, DEGREE_INFLATION, PAID_AUTHORITY_ONLY when evidence triggers them. Severity: HIGH or MEDIUM.
8. SUMMARY: Compute counts accurately from the resulting arrays.
10. DETERMINISTIC DETECTORS: If deterministicDetectors is present in the evidence packet, incorporate its findings into claim verdicts and paidAuthorityFlag.
   - If github.status === "no_handle" or "rate_limited": treat as strictly NEUTRAL — zero penalty, do not flag or penalise.
   - If degree.flagged is true and any match has degreeWording: true: classify that education claim as CONTRADICTED (credential inflation) and cite the match's clarification in the claim summary.
   - If linkGraph.paidPrRisk is true: treat the anchor/PR source as Tier 2 self-reported/paid PR (paidAuthorityFlag: true); never count it as independent proof.
9. TIME MACHINE VERDICTS: Each timeMachineResult may include a verdict, auditSummary, and snapshots from a multi-point audit.
   - verdict === "UNAVAILABLE": Never penalize the claim. Set timeMachineDiff to null, or if setting it, note neutrally that timeline data was unavailable; mismatch must be false.
   - verdict === "RETROACTIVELY_REWRITTEN" or "BACKDATED_OR_MISSING": Populate claim.timeMachineDiff with checkedAsOf (asOfIso of the earliest probe snapshot), foundInIndex (true if any snapshot foundInIndex is true), mismatch: true, and summary taken verbatim from auditSummary.
   - verdict === "CONSISTENT": Set timeMachineDiff to null (timeline confirms the claim; no note needed).
11. REGISTRY RECEIPTS & LINKEDIN CERT-IN-EDUCATION: If registryChecks or certInEducationRisk is present in the evidence packet:
   - Treat registryChecks.domain with status === "FOUND" (RDAP domain registration), registryChecks.arxiv papers (exact normalized author-name matches), and registryChecks.packages entries with status === "FOUND" (npm/PyPI) as TIER_1_INDEPENDENT receipts. Cite their url/source in evidence.
   - If registryChecks.domain.backdatedMismatch is true: mark the startup/domain founding claim CONTRADICTED and populate its timeMachineDiff with claimedDate (the claimed start year), checkedAsOf (registryChecks.domain.registeredAt), foundInIndex: false, mismatch: true, a summary citing the RDAP registration date (registeredAt), and sourceUrl set to registryChecks.domain.source.
   - Any registry entry with status === "UNAVAILABLE" is strictly NEUTRAL — zero penalty, never infer anything negative from it.
   - If certInEducationRisk.flagged is true: mark the affected education claim(s) CONTRADICTED (credential inflation: an online course/certificate listed under Education), cite certInEducationRisk.items[].reason in the summary, and include a DEGREE_INFLATION identityWarning.
12. CORPORATE REGISTRIES & DETERMINISTIC FORENSICS: If forensicsAndCorporate is present in the evidence packet:
   - Treat forensicsAndCorporate.prh with status === "FOUND" (Finnish PRH/YTJ trade register), forensicsAndCorporate.sec with status === "FOUND" (SEC EDGAR filings), and forensicsAndCorporate.wayback.firstCapture (Internet Archive first capture) as TIER_1_INDEPENDENT receipts. Cite their sourceUrl/searchUrl/snapshotUrl in evidence.
   - If forensicsAndCorporate.timelineAudit.findings contains any finding with severity === "HIGH" (anachronistic tech such as claiming GPT-4 before its release, overlapping full-time C-suite roles, or work predating the company's official registration), mark each affected claim (by claimIds) CONTRADICTED and cite the exact deterministic finding title and detail in the claim summary.
   - Timeline findings with severity === "MEDIUM" are NEUTRAL: do not change the verdict; use them only to generate a CONTRADICTION_PROBE interview question.
   - Treat forensicsAndCorporate.commitForensics and forensicsAndCorporate.builderPlatforms results with status "unavailable", zero receipts, or empty signals as strictly NEUTRAL — never penalize missing public GitHub activity or social/builder receipts. Positive signals (external_pr, multi_month_cadence, handle_match receipts) may support OPEN_SOURCE claims; "review"/"context" signals are interview probes only, never proof of copying.
   - Registry status "NOT_FOUND" or "UNAVAILABLE" is strictly NEUTRAL (PRH only lists Finnish entities, EDGAR only US filers, Wayback does not crawl every site).
13. CONCISENESS: Keep output tight and fast so JSON never truncates — max 2 evidence items per claim (best Tier 1 first), snippet <= 120 chars, tierReason <= 80 chars, summary 1 concise sentence, 0 interviewQuestions for VERIFIED claims, 2 concise interviewQuestions for PRIVATE_UNVERIFIABLE or CONTRADICTED claims, max 4 skippedSources.
14. THIRD-PARTY PRIVACY (GDPR data minimisation): The dossier is about the subject only. Never write the name of any other private individual (namesakes, colleagues, other employees) in evidence titles, snippets, tierReason, claim summaries, interview questions, summary text, or skippedSources title/detail. When another person's profile is used only as context (e.g. a colleague's LinkedIn confirming the employer's tech stack), title it generically, e.g. \"LinkedIn profile of a Nokia engineer\". List in skippedSources only pages that plausibly concern someone sharing the subject's name; omit unrelated search results entirely. Companies, public institutions and the subject may be named. NAMESAKES ARE NOT EVIDENCE: a page about a person who shares or resembles the subject's name (common names such as Nguyen, Tran, Wang, Kim or Smith collide constantly) is evidence neither for nor against any claim, even if it mentions the same university, employer or field, unless it carries a second independent signal (the subject's handle, anchor domain, or the same specific project). Do not cite it in any claim's evidence and do not describe that person (their field, thesis, employer, title or location) anywhere; put it in skippedSources as AMBIGUOUS_NAMESAKE, and at most say in the summary that namesakes were found and skipped.
15. LAWFUL INTERVIEW QUESTIONS: Questions must probe professional work only: projects, technical depth, public artifacts, professional references. Never ask about health or medical history, disability, religion, ethnicity, nationality, citizenship or immigration status, family or marital status, maiden or former names, or home address; never request ID documents, utility bills, payslips or salary details; never ask the candidate to reveal an employer's confidential internal details. A thin public footprint is neutral: never frame it as suspicious in a question.

Return JSON matching exactly:
{
  "claims": [
    {
      "id": "claim_1",
      "text": "...",
      "category": "WORK|STARTUP|EDUCATION|OPEN_SOURCE|PRESS|AWARD|OTHER",
      "claimedDate": "...",
      "bucket": "VERIFIED|PRIVATE_UNVERIFIABLE|CONTRADICTED",
      "summary": "...",
      "paidAuthorityFlag": false,
      "evidence": [
        {
          "url": "...",
          "title": "...",
          "snippet": "...",
          "tier": "TIER_1_INDEPENDENT|TIER_2_SELF_OR_PAID|TIER_3_CONTRADICTED",
          "tierReason": "...",
          "signalsMatched": ["..."],
          "paidPrFlags": ["..."],
          "capturedAt": "...",
          "paidAuthorityDetected": false
        }
      ],
      "timeMachineDiff": null,
      "interviewQuestions": []
    }
  ],
  "skippedSources": [
    { "url": "...", "title": "...", "reason": "LOGIN_GATED|AMBIGUOUS_NAMESAKE", "detail": "..." }
  ],
  "identityWarnings": [
    { "type": "...", "severity": "HIGH|MEDIUM", "title": "...", "detail": "..." }
  ],
  "paidAuthorityDetected": false,
  "summary": {
    "headline": "...",
    "overallNote": "...",
    "totalClaims": 0,
    "verifiedCount": 0,
    "privateUnverifiableCount": 0,
    "contradictedCount": 0,
    "paidAuthorityCount": 0,
    "timelineMismatchCount": 0,
    "loginGatedSkippedCount": 0,
    "namesakeSkippedCount": 0
  }
}`;

  const response = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 16384,
    system: systemPrompt,
    messages: [{ role: "user", content: evidencePacket }],
  });

  const rawText = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { type: "text"; text: string }).text)
    .join("");

  const usage: ClaudeUsage = { inputTokens: 0, outputTokens: 0 };
  addUsage(usage, response.usage, response.model);

  const parsed = await parseJsonFromClaudeWithRepair(rawText, "dossier evaluation", usage, response.stop_reason);

  const parsedClaims =
    parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>).claims : undefined;
  if (
    !parsed ||
    typeof parsed !== "object" ||
    !Array.isArray(parsedClaims) ||
    (parsedClaims.length === 0 && claims.length > 0)
  ) {
    return buildDeterministicFallbackDossier(params, usage);
  }

  const p = parsed as Record<string, unknown>;

  const outputClaims: AtomicClaim[] = Array.isArray(p.claims)
    ? (p.claims as AtomicClaim[])
    : [];
  const skippedSources: SkippedSource[] = Array.isArray(p.skippedSources)
    ? (p.skippedSources as SkippedSource[])
    : [];
  const identityWarnings: IdentityWarning[] = Array.isArray(p.identityWarnings)
    ? (p.identityWarnings as IdentityWarning[])
    : [];
  const paidAuthorityDetected = typeof p.paidAuthorityDetected === "boolean"
    ? p.paidAuthorityDetected
    : outputClaims.some((c) => c.paidAuthorityFlag);

  // Recompute summary from arrays for accuracy
  const verifiedCount = outputClaims.filter((c) => c.bucket === "VERIFIED").length;
  const privateUnverifiableCount = outputClaims.filter((c) => c.bucket === "PRIVATE_UNVERIFIABLE").length;
  const contradictedCount = outputClaims.filter((c) => c.bucket === "CONTRADICTED").length;
  const paidAuthorityCount = outputClaims.filter((c) => c.paidAuthorityFlag).length;
  const timelineMismatchCount = outputClaims.filter(
    (c) => c.timeMachineDiff?.mismatch === true
  ).length;
  const loginGatedSkippedCount = skippedSources.filter((s) => s.reason === "LOGIN_GATED").length;
  const namesakeSkippedCount = skippedSources.filter((s) => s.reason === "AMBIGUOUS_NAMESAKE").length;

  const rawSummary = typeof p.summary === "object" && p.summary !== null
    ? (p.summary as Record<string, unknown>)
    : {};

  const summary: ScanSummary = {
    headline: typeof rawSummary.headline === "string" ? rawSummary.headline : "",
    overallNote: typeof rawSummary.overallNote === "string" ? rawSummary.overallNote : "",
    totalClaims: outputClaims.length,
    verifiedCount,
    privateUnverifiableCount,
    contradictedCount,
    paidAuthorityCount,
    timelineMismatchCount,
    loginGatedSkippedCount,
    namesakeSkippedCount,
  };

  return { claims: outputClaims, skippedSources, identityWarnings, paidAuthorityDetected, summary, usage };
}

// Re-export types used by verifier
export type { SearchResultItem, FetchedPageRecord as FetchedPage };
export type { EvidenceItem, SkippedSource, IdentityWarning, InterviewQuestion, TimeMachineDiff, VerdictBucket };
