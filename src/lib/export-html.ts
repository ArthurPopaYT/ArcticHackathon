/**
 * Verifyr — Printable Executive Dossier (Recruiter / VC Pro).
 *
 * exportDossierToPrintableHtml(report) returns ONE self-contained HTML document:
 * no external CSS/JS/fonts/images, so it can be downloaded, emailed or opened offline,
 * then "Print / Save as PDF" in one click. All report text is HTML-escaped and only
 * http(s) links are rendered as anchors (scraped content is untrusted).
 *
 * Output is evidence + questions for a human reviewer — never an automated decision.
 */

import type {
  AtomicClaim,
  EvidenceItem,
  IdentityWarning,
  InterviewQuestion,
  ScanReport,
  SourceTier,
  VerdictBucket,
} from "../types/dossier";

/* ------------------------------------------------------------------ */
/* Safe helpers                                                        */
/* ------------------------------------------------------------------ */

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;",
};

/** Escapes text for HTML element content AND quoted attribute values. */
export function escapeHtml(value: unknown): string {
  const s = value === null || value === undefined ? "" : String(value);
  return s.replace(/[&<>"'`]/g, (c) => HTML_ESCAPES[c] ?? c);
}

/** Returns a normalised http(s) URL, or null for javascript:, data:, relative or malformed URLs. */
function safeHttpUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function link(label: string, url: string | undefined): string {
  const safe = safeHttpUrl(url);
  return safe
    ? `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(label)}</a>`
    : `<span class="muted">${escapeHtml(label)}</span>`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function fmtDate(iso: string | undefined): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  return new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
}

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0;
}

/* ------------------------------------------------------------------ */
/* Labels (aligned with src/types/dossier.ts)                          */
/* ------------------------------------------------------------------ */

const BUCKET_META: Record<VerdictBucket, { label: string; icon: string; cls: string }> = {
  VERIFIED: { label: "Verified", icon: "✓", cls: "verified" },
  PRIVATE_UNVERIFIABLE: { label: "Private / Not publicly checkable", icon: "○", cls: "private" },
  CONTRADICTED: { label: "Contradicted", icon: "✕", cls: "contradicted" },
};

const BUCKET_ORDER: VerdictBucket[] = ["CONTRADICTED", "PRIVATE_UNVERIFIABLE", "VERIFIED"];

const TIER_META: Record<SourceTier, { short: string; long: string; cls: string }> = {
  TIER_1_INDEPENDENT: { short: "Tier 1", long: "Independent source", cls: "t1" },
  TIER_2_SELF_OR_PAID: { short: "Tier 2", long: "Self-published or paid", cls: "t2" },
  TIER_3_CONTRADICTED: { short: "Tier 3", long: "Contradicts claim", cls: "t3" },
};

const QUESTION_TYPE_LABEL: Record<InterviewQuestion["targetType"], string> = {
  TECHNICAL_PROBE: "Technical probe",
  REFERENCE_CHECK: "Reference check",
  CONTRADICTION_PROBE: "Contradiction probe",
};

const WARNING_TYPE_LABEL: Record<IdentityWarning["type"], string> = {
  TWO_ACTIVE_LIVES: "Two active identities",
  ONE_WAY_LINK: "One-way link",
  ACCOUNT_AGE_MISMATCH: "Account age mismatch",
  DEGREE_INFLATION: "Degree inflation",
  PAID_AUTHORITY_ONLY: "Paid authority only",
  TIMELINE_INCONSISTENCY: "Timeline inconsistency",
};

/* ------------------------------------------------------------------ */
/* Styles — pure white, system fonts, print-first                      */
/* ------------------------------------------------------------------ */

const CSS_BASE = `
*,*::before,*::after{box-sizing:border-box}
:root{--ink:#0a0a0a;--ink2:#3f3f46;--muted:#71717a;--line:#e4e4e7;--soft:#fafafa;
--green:#15803d;--green-bg:#f0fdf4;--grey:#52525b;--grey-bg:#f4f4f5;--red:#b91c1c;--red-bg:#fef2f2;
--amber:#b45309;--amber-bg:#fffbeb;--blue:#1d4ed8;--blue-bg:#eff6ff}
html{background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{margin:0;background:#fff;color:var(--ink);font:13px/1.55 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Segoe UI",Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased}
.page{max-width:880px;margin:0 auto;padding:48px 40px 64px}
a{color:var(--blue);text-decoration:none;word-break:break-all}
a:hover{text-decoration:underline}
h1{font-size:26px;letter-spacing:-.02em;margin:0 0 4px;font-weight:650}
h2{font-size:15px;letter-spacing:-.01em;margin:36px 0 12px;font-weight:650;padding-bottom:8px;border-bottom:1px solid var(--line)}
h3{font-size:13px;margin:0;font-weight:600}
.muted{color:var(--muted)}
.eyebrow{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);font-weight:600}
.toolbar{display:flex;justify-content:flex-end;gap:8px;margin-bottom:24px}
.btn{font:inherit;font-weight:600;font-size:12px;border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:8px;padding:8px 14px;cursor:pointer}
.btn.primary{background:var(--ink);color:#fff;border-color:var(--ink)}
header.top{display:flex;justify-content:space-between;align-items:flex-start;gap:24px;padding-bottom:20px;border-bottom:1px solid var(--line)}
.meta{display:grid;grid-template-columns:auto auto;gap:2px 14px;font-size:12px;color:var(--ink2);text-align:right}
.meta dt{color:var(--muted)}.meta dd{margin:0;font-variant-numeric:tabular-nums}
.headline{margin:20px 0 4px;font-size:15px;font-weight:600}
.note{color:var(--ink2);margin:0}
.bar{display:flex;height:10px;border-radius:999px;overflow:hidden;background:var(--grey-bg);margin:18px 0 12px}
.bar span{display:block;height:100%}
.bar .verified{background:var(--green)}.bar .private{background:#a1a1aa}.bar .contradicted{background:var(--red)}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}
.stat{border:1px solid var(--line);border-radius:10px;padding:12px 14px}
.stat .n{font-size:22px;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.stat .l{font-size:11px;color:var(--muted)}
.stat.verified .n{color:var(--green)}.stat.contradicted .n{color:var(--red)}.stat.paid .n{color:var(--amber)}
.pill{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:600;border-radius:999px;padding:2px 8px;white-space:nowrap;border:1px solid transparent}
.pill.verified,.pill.t1{color:var(--green);background:var(--green-bg);border-color:#bbf7d0}
.pill.private{color:var(--grey);background:var(--grey-bg);border-color:var(--line)}
.pill.contradicted,.pill.t3,.pill.high{color:var(--red);background:var(--red-bg);border-color:#fecaca}
.pill.t2,.pill.medium,.pill.paid{color:var(--amber);background:var(--amber-bg);border-color:#fde68a}
`;

const CSS_SECTIONS = `
.warn{border:1px solid var(--line);border-left:3px solid var(--amber);border-radius:8px;padding:10px 14px;margin-bottom:8px;break-inside:avoid}
.warn.high{border-left-color:var(--red)}
.warn .t{display:flex;gap:8px;align-items:center;margin-bottom:4px}
.empty{color:var(--muted);font-style:italic}
table{width:100%;border-collapse:collapse;font-size:12px}
th{text-align:left;font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;padding:8px 10px;border-bottom:1px solid var(--line);background:var(--soft)}
td{padding:10px;border-bottom:1px solid var(--line);vertical-align:top}
tr{break-inside:avoid}
td.claim{width:34%}td.verdict{width:16%}
.claim .txt{font-weight:600;margin-bottom:2px}
.claim .sum{color:var(--ink2)}
.ev{margin:0;padding:0;list-style:none}
.ev li{margin-bottom:6px}
.ev .src{display:flex;gap:6px;align-items:baseline;flex-wrap:wrap}
.ev .why{color:var(--muted);font-size:11px}
.tm{margin-top:6px;padding:8px 10px;border-radius:8px;background:var(--blue-bg);font-size:11px;color:var(--ink2)}
.tm.mismatch{background:var(--red-bg)}
.q{border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin-bottom:10px;break-inside:avoid}
.q .head{display:flex;justify-content:space-between;gap:10px;margin-bottom:6px}
.q .claimref{font-size:11px;color:var(--muted)}
.q .text{font-size:13.5px;font-weight:600;margin:4px 0 6px}
.q .listen{font-size:12px;color:var(--ink2);margin-bottom:10px}
.checks{display:flex;gap:18px;flex-wrap:wrap;font-size:12px;margin-bottom:10px}
.checks label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.checks input{width:13px;height:13px;margin:0;accent-color:#0a0a0a}
.notes{border:1px dashed #d4d4d8;border-radius:8px;min-height:64px;padding:8px 10px;font-size:11px;color:#a1a1aa}
.sign{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:28px;font-size:11px;color:var(--muted)}
.sign div{border-top:1px solid var(--ink2);padding-top:6px}
footer{margin-top:40px;padding-top:14px;border-top:1px solid var(--line);font-size:11px;color:var(--muted)}
@page{size:A4;margin:16mm 14mm}
@media print{
  .no-print{display:none!important}
  .page{max-width:none;padding:0}
  a{color:var(--ink);text-decoration:underline}
  h2{break-after:avoid}
  .scorecard{break-before:page}
  thead{display:table-header-group}
  .notes{color:transparent}
}
`;

/* ------------------------------------------------------------------ */
/* Sections                                                            */
/* ------------------------------------------------------------------ */

function bucketPill(bucket: VerdictBucket): string {
  const m = BUCKET_META[bucket] ?? BUCKET_META.PRIVATE_UNVERIFIABLE;
  return `<span class="pill ${m.cls}">${m.icon} ${escapeHtml(m.label)}</span>`;
}

function tierPill(tier: SourceTier): string {
  const m = TIER_META[tier] ?? TIER_META.TIER_2_SELF_OR_PAID;
  return `<span class="pill ${m.cls}" title="${escapeHtml(m.long)}">${escapeHtml(m.short)} · ${escapeHtml(m.long)}</span>`;
}

function renderHeader(r: ScanReport): string {
  const { input } = r;
  const subtitle = [input.companyOrOrg, input.handle ? `@${input.handle.replace(/^@/, "")}` : undefined]
    .filter(Boolean)
    .map((s) => escapeHtml(s))
    .join(" · ");
  const plan = r.unlockPlan === "PRO" ? "Recruiter / VC Pro" : r.unlockPlan === "ONE_TIME" ? "Pay-per-dossier" : r.unlocked ? "Unlocked" : "Teaser";
  return `
<header class="top">
  <div>
    <div class="eyebrow">Verifyr · Proof-of-Work Dossier</div>
    <h1>${escapeHtml(input.name || "Unnamed subject")}</h1>
    ${subtitle ? `<div class="muted">${subtitle}</div>` : ""}
    ${input.anchorUrl ? `<div style="margin-top:6px">${link(input.anchorUrl, input.anchorUrl)}</div>` : ""}
  </div>
  <dl class="meta">
    <dt>Dossier ID</dt><dd>${escapeHtml(r.id)}</dd>
    <dt>Generated</dt><dd>${escapeHtml(fmtDate(r.createdAt))}</dd>
    <dt>Status</dt><dd>${escapeHtml(r.status)}</dd>
    <dt>Plan</dt><dd>${escapeHtml(plan)}</dd>
  </dl>
</header>`;
}

/** Counts are recomputed from claims (source of truth); summary counts are a fallback. */
export function bucketCounts(r: ScanReport): Record<VerdictBucket, number> & { total: number } {
  const c = { VERIFIED: 0, PRIVATE_UNVERIFIABLE: 0, CONTRADICTED: 0, total: 0 };
  if (r.claims.length) {
    for (const cl of r.claims) if (cl.bucket in c) c[cl.bucket]++;
  } else {
    c.VERIFIED = r.summary.verifiedCount || 0;
    c.PRIVATE_UNVERIFIABLE = r.summary.privateUnverifiableCount || 0;
    c.CONTRADICTED = r.summary.contradictedCount || 0;
  }
  c.total = c.VERIFIED + c.PRIVATE_UNVERIFIABLE + c.CONTRADICTED;
  return c;
}

function renderSummary(r: ScanReport): string {
  const c = bucketCounts(r);
  const paid = r.claims.length ? r.claims.filter((x) => x.paidAuthorityFlag).length : r.summary.paidAuthorityCount || 0;
  const seg = (b: VerdictBucket) => {
    const p = pct(c[b], c.total);
    return p > 0 ? `<span class="${BUCKET_META[b].cls}" style="width:${p}%" title="${escapeHtml(BUCKET_META[b].label)}: ${c[b]}"></span>` : "";
  };
  return `
<section>
  ${r.summary.headline ? `<p class="headline">${escapeHtml(r.summary.headline)}</p>` : ""}
  ${r.summary.overallNote ? `<p class="note">${escapeHtml(r.summary.overallNote)}</p>` : ""}
  <div class="bar" role="img" aria-label="Verified ${c.VERIFIED}, private ${c.PRIVATE_UNVERIFIABLE}, contradicted ${c.CONTRADICTED}">
    ${seg("VERIFIED")}${seg("PRIVATE_UNVERIFIABLE")}${seg("CONTRADICTED")}
  </div>
  <div class="stats">
    <div class="stat verified"><div class="n">${c.VERIFIED}</div><div class="l">✓ Verified · ${pct(c.VERIFIED, c.total)}%</div></div>
    <div class="stat private"><div class="n">${c.PRIVATE_UNVERIFIABLE}</div><div class="l">○ Private · zero penalty · ${pct(c.PRIVATE_UNVERIFIABLE, c.total)}%</div></div>
    <div class="stat contradicted"><div class="n">${c.CONTRADICTED}</div><div class="l">✕ Contradicted</div></div>
    <div class="stat paid"><div class="n">${paid}</div><div class="l">Paid-authority flags</div></div>
  </div>
</section>`;
}

function renderWarnings(warnings: IdentityWarning[]): string {
  const sorted = [...warnings].sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "HIGH" ? -1 : 1));
  const body = sorted.length
    ? sorted
        .map(
          (w) => `
  <div class="warn ${w.severity === "HIGH" ? "high" : ""}">
    <div class="t"><span class="pill ${w.severity === "HIGH" ? "high" : "medium"}">${escapeHtml(w.severity)}</span>
      <h3>${escapeHtml(w.title)}</h3><span class="muted">· ${escapeHtml(WARNING_TYPE_LABEL[w.type] ?? w.type)}</span></div>
    <div>${escapeHtml(w.detail)}</div>
  </div>`,
        )
        .join("")
    : `<p class="empty">No identity warnings detected.</p>`;
  return `<section><h2>Identity Warnings</h2>${body}</section>`;
}

function renderEvidence(ev: EvidenceItem): string {
  const label = ev.title?.trim() || hostOf(ev.url);
  const flags = ev.paidPrFlags.length
    ? ` <span class="pill paid" title="${escapeHtml(ev.paidPrFlags.join(", "))}">Paid PR</span>`
    : "";
  const captured = ev.capturedAt ? ` <span class="muted">· captured ${escapeHtml(fmtDate(ev.capturedAt))}</span>` : "";
  return `<li>
    <div class="src">${tierPill(ev.tier)}${flags} ${link(label, ev.url)}${captured}</div>
    ${ev.tierReason ? `<div class="why">${escapeHtml(ev.tierReason)}</div>` : ""}
  </li>`;
}

function renderTimeMachine(claim: AtomicClaim): string {
  const d = claim.timeMachineDiff;
  if (!d) return "";
  return `<div class="tm ${d.mismatch ? "mismatch" : ""}">
    <strong>Historical check${d.mismatch ? " · mismatch" : " · consistent"}</strong> — claimed ${escapeHtml(d.claimedDate || "—")},
    checked as of ${escapeHtml(fmtDate(d.checkedAsOf))}${d.foundInIndex ? "" : " (not in index at that date)"}.
    ${escapeHtml(d.summary)} ${d.sourceUrl ? link("source", d.sourceUrl) : ""}
  </div>`;
}

function renderReceipts(claims: AtomicClaim[]): string {
  if (!claims.length) return `<section><h2>Claim-by-Claim Receipts</h2><p class="empty">No claims extracted.</p></section>`;
  const sorted = [...claims].sort((a, b) => BUCKET_ORDER.indexOf(a.bucket) - BUCKET_ORDER.indexOf(b.bucket));
  const rows = sorted
    .map((c, i) => {
      const evidence = c.evidence.length
        ? `<ul class="ev">${c.evidence.map(renderEvidence).join("")}</ul>`
        : `<span class="empty">${c.bucket === "PRIVATE_UNVERIFIABLE" ? "No public source — neutral, zero penalty." : "No supporting source found."}</span>`;
      return `<tr>
      <td class="claim"><div class="txt">${i + 1}. ${escapeHtml(c.text)}</div>
        <div class="muted" style="font-size:11px">${escapeHtml(c.category)}${c.claimedDate ? ` · ${escapeHtml(c.claimedDate)}` : ""}</div>
        ${c.summary ? `<div class="sum">${escapeHtml(c.summary)}</div>` : ""}</td>
      <td class="verdict">${bucketPill(c.bucket)}${c.paidAuthorityFlag ? `<div style="margin-top:6px"><span class="pill paid">Paid authority</span></div>` : ""}</td>
      <td>${evidence}${renderTimeMachine(c)}</td>
    </tr>`;
    })
    .join("");
  return `<section><h2>Claim-by-Claim Receipts</h2>
  <table><thead><tr><th>Claim</th><th>Verdict</th><th>Evidence & receipts</th></tr></thead><tbody>${rows}</tbody></table></section>`;
}

function renderScorecard(claims: AtomicClaim[]): string {
  const items = claims.flatMap((c) => c.interviewQuestions.map((q) => ({ q, claim: c })));
  if (!items.length) {
    return `<section class="scorecard"><h2>BS-Detector Interview Scorecard</h2><p class="empty">No interview questions generated.</p></section>`;
  }
  const cards = items
    .map(({ q, claim }, i) => {
      const name = `q${i + 1}`;
      return `<div class="q">
      <div class="head"><span class="pill ${claim.bucket === "CONTRADICTED" ? "contradicted" : "private"}">${escapeHtml(QUESTION_TYPE_LABEL[q.targetType] ?? q.targetType)}</span>
        <span class="claimref">Re: ${escapeHtml(claim.text)}</span></div>
      <div class="text">Q${i + 1}. ${escapeHtml(q.question)}</div>
      <div class="listen"><strong>Listen for:</strong> ${escapeHtml(q.whatToListenFor)}</div>
      <div class="checks">
        <label><input type="checkbox" name="${name}" value="strong"> Strong / Verified</label>
        <label><input type="checkbox" name="${name}" value="partial"> Partial</label>
        <label><input type="checkbox" name="${name}" value="evaded"> Evaded / Red flag</label>
      </div>
      <div class="notes" contenteditable="true">Interviewer notes…</div>
    </div>`;
    })
    .join("");
  return `<section class="scorecard"><h2>BS-Detector Interview Scorecard</h2>
  <p class="muted" style="margin-top:-4px">${items.length} question${items.length === 1 ? "" : "s"} targeting private or contradicted claims. Tick one box per question.</p>
  ${cards}
  <div class="sign"><div>Interviewer</div><div>Date</div><div>Overall decision (human)</div></div></section>`;
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/** Returns a complete, self-contained HTML document (UTF-8) for the given report. */
export function exportDossierToPrintableHtml(report: ScanReport): string {
  const title = `Verifyr Dossier — ${report.input.name || report.id}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:">
<title>${escapeHtml(title)}</title>
<style>${CSS_BASE}${CSS_SECTIONS}</style>
</head>
<body>
<main class="page">
  <div class="toolbar no-print">
    <button class="btn primary" type="button" onclick="window.print()">Print / Save as PDF</button>
  </div>
  ${renderHeader(report)}
  ${renderSummary(report)}
  ${renderWarnings(report.identityWarnings)}
  ${renderReceipts(report.claims)}
  ${renderScorecard(report.claims)}
  <footer>
    Generated by Verifyr. This dossier lists public evidence and open questions for a human reviewer; it is not an automated hiring
    or investment decision. “Private / Not publicly checkable” means no public source was found (e.g. closed-source or corporate work)
    and carries zero penalty. Report ID ${escapeHtml(report.id)}.
  </footer>
</main>
</body>
</html>
`;
}
