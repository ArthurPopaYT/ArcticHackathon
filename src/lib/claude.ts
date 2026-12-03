import Anthropic from "@anthropic-ai/sdk";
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
}

function addUsage(acc: ClaudeUsage, usage?: { input_tokens?: number | null; output_tokens?: number | null } | null): void {
  acc.inputTokens += usage?.input_tokens ?? 0;
  acc.outputTokens += usage?.output_tokens ?? 0;
}

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-4-6";

// ─── Anchor Validation ────────────────────────────────────────────────────────

export function validateAnchorInput(input: ScanInput): { valid: boolean; error?: string } {
  if (!input.name?.trim()) {
    return { valid: false, error: "Name is required." };
  }
  const hasAnchor =
    !!input.anchorUrl?.trim() ||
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
  usage?: { inputTokens: number; outputTokens: number };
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
  usage?: { inputTokens: number; outputTokens: number };
}

// ─── JSON Parser Helper ───────────────────────────────────────────────────────

function parseJsonFromClaude(raw: string): unknown {
  // Strip markdown code fences
  let cleaned = raw.replace(/^```(?:json)?\s*/m, "").replace(/\s*```\s*$/m, "").trim();

  // Extract first {...} block
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start !== -1 && end !== -1 && end > start) {
    cleaned = cleaned.slice(start, end + 1);
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

async function parseJsonFromClaudeWithRepair(
  raw: string,
  repairContext: string,
  usageAcc?: ClaudeUsage
): Promise<unknown> {
  const first = parseJsonFromClaude(raw);
  if (first !== null) return first;

  // Retry with repair prompt
  const repairMsg = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 4096,
    messages: [
      {
        role: "user",
        content:
          `The following JSON is malformed. Please return ONLY valid JSON with no explanation, no markdown fences, no extra text.\n\nContext: ${repairContext}\n\nMalformed JSON:\n${raw}`,
      },
    ],
  });
  if (usageAcc) addUsage(usageAcc, repairMsg.usage);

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
- Extract 3–8 atomic claims. Each claim must be a single verifiable assertion.
- Design up to 8 search queries. Use compound queries: "Full Name" "Company", "Full Name" "Project", site:linkedin.com/in/, site:linkedin.com/pulse/, github.com/<handle>, npm, PyPI, arXiv, Crunchbase as relevant.
- Design up to 4 timeMachineChecks only for claims with specific dates, startup launches, or domain/role launches.
- timeMachineChecks.asOfIso must be RFC 3339 with Z timezone (e.g., "2021-03-01T00:00:00Z").
- For ANY claim with category "AWARD" (hackathons, competitions, prizes, recognitions — e.g. "JunctionX Lisbon 2025", "Forbes 30 Under 30"): ALWAYS generate a dedicated search query targeting the official winners or award roster page (e.g., \`"JunctionX Lisbon 2025" winners\`, \`site:forbes.com "30 Under 30" "<Name>"\`). These queries must check the claim against the primary official list with clickable citations so unconfirmed award claims are directly verified against official sources.`;

  const response = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: 4096,
    system: systemPrompt,
    messages: [{ role: "user", content: inputSummary }],
  });

  const rawText = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { type: "text"; text: string }).text)
    .join("");

  const usage: ClaudeUsage = { inputTokens: 0, outputTokens: 0 };
  addUsage(usage, response.usage);

  const parsed = await parseJsonFromClaudeWithRepair(rawText, "claim extraction plan", usage);

  if (!parsed || typeof parsed !== "object") {
    return { claims: [], searchQueries: [], timeMachineChecks: [], usage };
  }

  const p = parsed as Record<string, unknown>;
  return {
    claims: Array.isArray(p.claims) ? (p.claims as ExtractedClaim[]) : [],
    searchQueries: Array.isArray(p.searchQueries) ? (p.searchQueries as SearchQueryPlan[]) : [],
    timeMachineChecks: Array.isArray(p.timeMachineChecks)
      ? (p.timeMachineChecks as TimeMachineCheckPlan[])
      : [],
    usage,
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
        results: s.results.slice(0, 5).map((r) => ({
          url: r.url,
          title: r.title,
          snippet: r.snippet.slice(0, 300),
          publishedAt: r.publishedAt,
        })),
      })),
      fetchedPages: fetchedPages.map((p) => ({
        url: p.url,
        title: p.title,
        loginGated: p.loginGated,
        statusCode: p.statusCode,
        paidPrFlags: p.paidPrFlags,
        contentExcerpt: p.loginGated ? "" : p.content.slice(0, 1500),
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
    },
    null,
    2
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
6. INTERVIEW QUESTIONS: Generate exactly 3 sharp, claim-specific questions for EVERY claim classified as PRIVATE_UNVERIFIABLE or CONTRADICTED. Each question must have targetType (TECHNICAL_PROBE, REFERENCE_CHECK, or CONTRADICTION_PROBE), question, and whatToListenFor.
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
    max_tokens: 16000,
    system: systemPrompt,
    messages: [{ role: "user", content: evidencePacket }],
  });

  const rawText = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { type: "text"; text: string }).text)
    .join("");

  const usage: ClaudeUsage = { inputTokens: 0, outputTokens: 0 };
  addUsage(usage, response.usage);

  const parsed = await parseJsonFromClaudeWithRepair(rawText, "dossier evaluation", usage);

  if (!parsed || typeof parsed !== "object") {
    const emptySummary: ScanSummary = {
      headline: "Evaluation failed",
      overallNote: "Could not parse Claude response.",
      totalClaims: 0,
      verifiedCount: 0,
      privateUnverifiableCount: 0,
      contradictedCount: 0,
      paidAuthorityCount: 0,
      timelineMismatchCount: 0,
      loginGatedSkippedCount: 0,
      namesakeSkippedCount: 0,
    };
    return {
      claims: [],
      skippedSources: [],
      identityWarnings: [],
      paidAuthorityDetected: false,
      summary: emptySummary,
      usage,
    };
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
