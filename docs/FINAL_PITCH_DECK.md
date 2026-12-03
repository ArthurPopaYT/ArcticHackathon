# Verifyr — Final 5-Slide Deck (1:30 live pitch)

> Source of truth for every number on stage. Each stat is tied to something a judge can check in the repo or app.
> Demo people: **Mitchell Hashimoto** (real, public facts only) · **Veera Kuvitelma (fictional)** · **Alex Larper (fictional)** — always say "fictional".

## Stat sheet — say these exactly

| Say on stage | Where it comes from | Exact wording guard |
|---|---|---|
| **"About 19 cents to produce a dossier"** | Live per-scan telemetry in the full dossier (`src/lib/telemetry.ts`): Keenable calls × $0.004 + Claude tokens. Reference scan: 14 Keenable calls + 25k/4k tokens = **$0.191** | "about", it is measured per scan and varies a little |
| **"About 84% gross margin on a $4.99 unlock"** | Same telemetry: ($4.99 − Creem 3.9% + $0.40 − $0.19) / $4.99 = **84.3%** | Margin is *after* Creem's fee |
| **"$4.99 per dossier, $29 a month for Pro"** | Creem Test Mode checkout + webhook (`/api/checkout`, `/api/webhook/creem`) | Pro = 15 dossiers/month |
| **"81.5% of GitHub contributions are in private repos"** | GitHub Octoverse 2025: 4.97B private vs 1.12B public contributions | Not "82%" |
| **"Built for human oversight under EU AI Act Article 14"** | Audit certificate in the **B2B & Compliance Toolkit** (`src/lib/compliance-audit.ts`) | Never "compliant" |
| **"100% precision, zero false flags on our 15-case benchmark"** | `npx tsx scripts/eval-benchmark.ts` — re-run live 2026-12-03: **15/15 passed** (11 classification + 4 live registry lookups: PRH, SEC EDGAR, Wayback). Confusion matrix **TP 4 · FP 0 · TN 7 · FN 0** → precision 100%, recall 100%. **0/5 false flags on private engineers, 0/7 on all honest profiles.** Edge-case guardrails 25/25 | It benchmarks the deterministic timeline/registry engines, not Claude, and n=15. Never say "100% accurate" |

⛔ **Never say:** "Time Machine works" · "LARPer score" · "liar / fraud / fake person" · "AI Act compliant" · "82%" · "100% accurate" · any real private person's name.

---

## Slide 1 — Anyone can fake a track record now
- AI writes the CV, the "Harvard grad" bio and the "Founder of the Year" press release in an afternoon.
- Startups, VCs and agency buyers still sign on claims nobody checks.
- **Say (≈18 s):** "Hiring and investing still run on stories. In 2026 a story takes an afternoon to fake. Verifyr checks every claim, and shows you the receipt."

## Slide 2 — Today's checks fail both ways
- **AI detectors:** a black-box "72% fake" score. No evidence, no appeal, and it fails the human-oversight test of the EU AI Act, Article 14.
- **GitHub stalking:** **81.5%** of contributions are private (GitHub Octoverse 2025), so honest senior engineers look empty.
- **Say:** "Detectors accuse without evidence. GitHub is blind to private work. Buyers need proof they can defend."

## Slide 3 — How Verifyr works
1. **Extract.** Claude turns a CV, bio or LinkedIn PDF into atomic claims.
2. **Search and fetch.** **Keenable** finds independent sources for each claim; registries (Finnish PRH, SEC EDGAR, Wayback) anchor dates.
3. **Tier.** Tier 1 independent · Tier 2 self-published / **paid PR wire** · Tier 3 contradicts.
4. **Three buckets.** ✅ Verified · ⚪ Private, zero penalty · ❌ Contradicted. Every verdict has a receipt.
5. **Next steps.** BS-Detector interview questions, a right-to-respond email and a reference-check kit.
- **Proof it's careful:** **100% precision, 0 false flags** on our 15-case benchmark, including 5 private-engineer profiles.
- **Say:** "Claims in, receipts out, plus the questions to ask next. On our 15-case benchmark it raised zero false flags."

## Slide 4 — Business model (Creem)
- Free teaser → **$4.99** dossier unlock → **$29/mo** Recruiter / VC Pro (15 dossiers, printable dossier, audit certificate, candidate comparison).
- **~$0.19** cost per dossier, measured live per scan → **~84%** gross margin after Creem's fee.
- Buyers: startups hiring founding / AI engineers · VCs and angels vetting founders · companies vetting agencies.
- **Say:** "Free to see the problem, $4.99 to see the proof, $29 a month if you do this every week. Each dossier costs us about 19 cents."

## Slide 5 — Live demo / why us
- Mitchell ✅ → Veera ⚪ zero penalty → Alex ❌ → **Creem $4.99 checkout → webhook unlocks the dossier** → audit certificate.
- Why us: evidence, not scores · Keenable and Creem are the core loop, not add-ons · margin from scan one.
- **Close:** "Verifyr doesn't judge people. It checks claims."

---

## 1:30 timing

| Time | Slide | Action |
|---|---|---|
| 0:00–0:15 | 1 | Hook |
| 0:15–0:30 | 2 | Problem |
| 0:30–0:50 | 3 | How it works + benchmark line |
| 0:50–1:05 | 4 | Business model |
| 1:05–1:30 | 5 | Switch to live app (follow `docs/STAGE_RUNBOOK.md`) and close |
