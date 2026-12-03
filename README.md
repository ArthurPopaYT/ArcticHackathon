# LARPQ?

**Proof-of-work verification, backed by receipts.**

🔗 **Live:** https://verifyr-phi.vercel.app

LARPQ? turns a CV, bio or LinkedIn PDF into atomic claims and checks each one against independent public sources. Every verdict links to the page that supports or contradicts it. LARPQ? never scores the person. It returns evidence, plus the interview questions to ask about whatever it could not verify.

Built in one day at the **Arctic Express Hackathon** (Startup Sauna, Espoo, 3 Dec 2026).

---

## Why

- An AI can write a convincing "Harvard grad, Founder of the Year" profile in an afternoon. Startups, VCs and agency buyers act on claims nobody checks.
- AI-text detectors give a black-box "72 % fake" score, with no evidence and no appeal.
- Looking at someone's GitHub is not enough either: 81.5 % of GitHub contributions happen in private repos (Octoverse 2025), so honest senior engineers look empty.

LARPQ? sorts every claim into one of three buckets:

| Bucket | Meaning |
|---|---|
| ✅ **Verified** | An independent (Tier 1) source confirms it. Receipt linked. |
| ⚪ **Private / unverifiable** | No public evidence either way. **Zero penalty.** Gets an interview question instead. |
| ❌ **Contradicted** | A source or a deterministic check contradicts it. Receipt linked. |

Sources are tiered as well. **Tier 1** is independent (official registries, conference pages, Wikipedia, package registries). **Tier 2** is self-published or paid (personal sites, PR-wire press releases). **Tier 3** contradicts the claim.

## Try it

1. Open https://verifyr-phi.vercel.app.
2. Pick a preset or fill in your own subject. A **name plus at least one anchor** is required (URL, handle, company, bio text or LinkedIn PDF). Bare-name searches are refused (HTTP 400) on purpose, so LARPQ? never investigates a person from a name alone.
   - **Verified Public Builder**: a well-known open-source founder, public facts only.
   - **Private Corporate Senior**: *Veera Kuvitelma (fictional)*, a closed-source engineer. Expect ⚪, not ❌.
   - **Red Flag / Paid-PR & Timeline Mismatch**: *Alex Larper (fictional)*, a paid press-release award, a course listed as a degree, and impossible dates.
3. Watch the agent stream live. The free teaser shows the counts.
4. **Get Full Dossier ($4.99, Creem Test Mode)** unlocks every receipt, the identity warnings and the interview questions. You can also export the dossier as HTML or PDF.

All demo personas except the public builder are fictional. We checked that their names do not match real people.

## Sponsors in the core loop

### Keenable: the evidence engine
Every claim is checked against what Keenable finds, so without Keenable there are no receipts.
- **Search** (`searchWeb`): Claude plans targeted queries per claim, and Keenable runs them (max 3 concurrent).
- **Fetch** (`fetchPage`): Keenable retrieves each candidate source for evidence and paid-PR signals (PR-wire domains, "sponsored" markers).
- **Historical check** ([`time-machine-audit.ts`](src/lib/time-machine-audit.ts)): "Did this exist when the candidate says it did?" It uses Keenable Time Machine snapshots when they are enabled. Time Machine was not enabled on our key during the event, so it falls back to Keenable search with a `published_before` filter. That returns the earliest dated mention as a receipt (e.g. a 2010 Vagrant mention for a 2010 claim). No dated mention is *neutral, no penalty*, and it is cross-checked with the Wayback Machine's first capture.

Code: [`src/lib/keenable.ts`](src/lib/keenable.ts), orchestrated in [`src/lib/verifier.ts`](src/lib/verifier.ts).

### Creem: the business model
- **Free teaser → $4.99 one-time dossier → $29/mo Recruiter/VC Pro.**
- `/api/checkout` creates a Creem checkout carrying the `reportId` in metadata. `/api/webhook/creem` verifies the signature (`@creem_io/nextjs` `Webhook`) and unlocks the report. The paid content is only sent to the client after the webhook unlock.
- Pro metering and the credit ledger: [`src/lib/creem-metering.ts`](src/lib/creem-metering.ts).
- Unit economics: a scan costs about $0.19 in Keenable + Claude calls (measured live per scan), which gives about an 84 % gross margin on a $4.99 unlock after Creem's fee. Every report shows its own live cost and latency telemetry.

## How a scan works

```
 CV / bio / LinkedIn PDF ──► /api/scan (SSE stream)
        │
        ▼
 1 INIT      anchor validation (no bare names) · GitHub profile · degree-inflation check
 2 EXTRACT   Claude → atomic claims + Keenable search plan + historical checks
 3 SEARCH    Keenable search ─┐   in parallel, never fatal:
 4 FETCH     Keenable fetch   ├─  RDAP domain age · arXiv · npm/PyPI · PRH/YTJ (Finland)
 5 HISTORY   historical check ┘   · SEC EDGAR · Wayback first capture · commit & social forensics
 6 VERIFY    Claude weighs tiered evidence → 3 buckets + interview questions
             + deterministic checks: timeline audit (71 tech release dates, registry anchors,
               overlapping full-time C-suite roles) · identity graph · paid-PR / syndication
 7 DONE      teaser (free) │ full dossier (Creem unlock) · HTML/PDF export · telemetry
```

Design rules:
- **Deterministic checks back the LLM.** For example, "6 years of GPT-4" is caught by a release-date table, not by asking a model. Vague dates are read in the candidate's favour, and only HIGH findings count as a red flag.
- **Never fatal, never fake.** Every external lookup has a timeout. A source that is down is reported as *unavailable* and costs no points. It is never reported as *not found*.
- **Human in the loop.** The output is evidence and questions. A person makes the decision.
- **No scraping of login-gated sites.** LinkedIn is read only from the PDF the candidate exports. Namesakes and login-gated pages are skipped and counted.

## Stack

Next.js 15 (App Router) · React 19 · TypeScript · Tailwind · Anthropic Claude (Haiku 4.5 for claim extraction, Sonnet 4.6 for the dossier) · Keenable API · Creem (`@creem_io/nextjs`) · `unpdf` · deployed on Vercel.

```
src/
  app/            pages + API routes (scan SSE, report, checkout, Creem webhook, PDF extract, exports)
  components/     ScanForm, AgentStream, TeaserSummary, FullDossier, MethodologyPanel
  lib/
    verifier.ts             pipeline orchestration
    claude.ts               claim extraction + evidence evaluation
    keenable.ts             search / fetch / historical check
    timeline-engine.ts      deterministic timeline audit
    corporate-registries.ts PRH/YTJ, SEC EDGAR, Wayback
    registry-detectors.ts   RDAP, arXiv, npm, PyPI
    identity-graph.ts, detectors.ts, commit-forensics.ts, social-forensics.ts, avatar-forensics.ts
    linkedin-parser.ts      LinkedIn PDF → structured profile
    creem-metering.ts, compliance-audit.ts, recruiter-workflows.ts, export-*.ts, telemetry.ts
scripts/          test suites + evaluation benchmark
docs/             stage runbook, pitch & Q&A battlecard
```

## Tests and evaluation

All suites are plain TypeScript run with `tsx`. The live registry cases need network access.

| Suite | Command | Result (3 Dec 2026) |
|---|---|---|
| Evaluation benchmark: 15 cases (5 private engineers, 2 real builders, 4 LARP profiles, 4 live registry lookups) + 25 edge-case guardrails | `npx tsx scripts/eval-benchmark.ts` | precision 100 %, recall 100 %, **0/5 false flags on private engineers**, 25/25 guardrails |
| End-to-end audit (security, paywall, XSS guard) | `npx tsx scripts/e2e-audit.ts` | 68 / 68 |
| B2B suite (compliance certificate, recruiter workflows, Creem ledger) | `npx tsx scripts/test-b2b-suite.ts` | 93 / 93 |
| Pro features (dossier export, comparison) | `npx tsx scripts/test-pro-features.ts` | 52 / 52 |
| Forensics (commit, social, avatar) | `npx tsx scripts/test-amir-forensics.ts`* | 10 / 10 |
| Registries, LinkedIn parser + telemetry, identity graph / historical check | `test-registries.ts`, `test-linkedin-telemetry.ts`, `test-nghia-modules.ts` | all pass |
| Type check | `npm run typecheck` | clean |

\* This file uses top-level `await`. Run it as ESM (e.g. copy it to `.mts`).

The benchmark is small and hand-built. It shows the guardrails behave as designed. It is not a claim about accuracy in the wild.

## Run locally

```bash
npm install
cp .env.example .env.local   # or create it with the variables below
npm run dev                  # http://localhost:3000
```

| Variable | Needed for |
|---|---|
| `ANTHROPIC_API_KEY` | claim extraction and evaluation (`CLAUDE_MODEL` optional) |
| `KEENABLE_API_KEY` | search / fetch / historical check (`KEENABLE_BASE_URL` optional) |
| `CREEM_API_KEY`, `CREEM_WEBHOOK_SECRET`, `CREEM_PRODUCT_ID_UNLOCK`, `CREEM_PRODUCT_ID_PRO` | checkout and unlock (use Creem Test Mode) |
| `NEXT_PUBLIC_APP_URL` | checkout return URL |
| `GITHUB_TOKEN` *(optional)* | higher GitHub API rate limit |
| `SEC_EDGAR_USER_AGENT` *(optional)* | identifies the client to SEC EDGAR |

`GET /api/config` reports which keys are configured, without revealing them.

## Responsible use

- LARPQ? checks **claims, not people**. It never outputs a score, a "liar" label or a hiring decision.
- It uses public sources and documents the candidate provides. It never accesses login-gated sites.
- A private or unverifiable claim carries no penalty.
- EU AI Act: recruitment AI is high-risk (Annex III). LARPQ? is *built for* transparency and human oversight. We do not claim compliance.

## Team

Arthur · Amir · Naksh · Nghia, Arctic Express Hackathon 2026.
