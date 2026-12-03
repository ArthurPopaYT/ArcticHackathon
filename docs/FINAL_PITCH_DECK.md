# LARPQ? — Final 5-Slide Deck (1:30 live pitch)

> Source of truth for every number on stage. Each stat is tied to something a judge can check in the repo or app.
> Demo people: **Mitchell Hashimoto** (real, public facts only) · **Veera Kuvitelma (fictional)** · **Alex Larper (fictional)** — always say "fictional".
> **Live app:** https://verifyr-phi.vercel.app (checked 2026-12-03: HTTP 200, Anthropic + Keenable + Creem keys, webhook secret and both Creem products configured).

## What shipped on `main` (commit `636ee5f`) — the 4 features to show

| # | Feature | Where it is on screen | Status |
|---|---|---|---|
| 1 | **14-Engine Radar** (Claude Verdict · Keenable Search · Keenable Fetch · Dated Search · Identity Graph · 71-Tech Timeline · GitHub API · Commit Forensics · HF/HN/DEV.to · npm/PyPI · arXiv · RDAP · Wayback · PRH & SEC EDGAR) | **Agent log** panel: live during a scan on the home page; on any report open **"Agent log (N steps)"**. Shows "Active Engines x / 14" | ✅ on `main` |
| 1 | **Evidence Constellation**: subject → claims → source receipts, colour-coded by verdict and tier | Unlocked dossier (teaser shows the same graph with **locked receipts**) | ✅ on `main` |
| 1 | **Career Timeline**: "Chronological Proof-of-Work & Anachronism Audit" against a 71-tech release registry | Unlocked dossier, below the constellation | ✅ on `main` |
| 2 | **Live Creem checkout + webhook unlock**: $4.99 "Get Full Dossier" and $29/mo "Recruiter / VC Pro" | Teaser → **Unlock Full Receipts** card → Creem → "Confirming Creem payment webhook…" → full dossier | ✅ on `main` (Vercel unlock re-sealing fix `7784e38`). Re-test one checkout at pre-flight |
| 3 | **Zero-Penalty Neutrality**: private work never counts against anyone; registry corroboration via Finnish PRH (e.g. Nokia Oyj) + SEC EDGAR + Wayback; **0/5 false flags on private engineers, 0/7 on all honest profiles, 15/15 benchmark** | "Private · Neutral" bucket, distribution bar, Neutral Skips Audit Trail | ✅ on `main` |
| 4a | **SHA-256 Compliance Certificate** built for EU AI Act Art. 14 human oversight | Full dossier → **B2B & Compliance Toolkit** → EU AI Act / GDPR Audit Certificate | ✅ on `main` |
| 4b | **Third-party privacy**: namesakes' names withheld ("[name withheld]"), not linked, namesake URLs stored as SHA-256 in the certificate, Claude told never to name other private individuals | Neutral Skips Audit Trail, receipts, compliance JSON | ⚠️ **Not on `main` yet.** Lives on `nghia/dossier-privacy` (`3307643`, its own 10/10 tests pass). **Arthur: merge before 16:45.** Until it's merged, say only the fallback line below |

**4b wording rule.** If it's merged and deployed: "Other people's names are withheld everywhere; even namesake links are stored only as hashes." If it's not merged: "Namesakes are never attributed to the candidate; they're skipped, counted and carry zero penalty." Both are true on `main` today.

## Stat sheet — say these exactly

| Say on stage | Where it comes from | Exact wording guard |
|---|---|---|
| **"About 19 cents to produce a dossier"** | Live per-scan telemetry in the full dossier (`src/lib/telemetry.ts`): Keenable calls × $0.004 + Claude tokens. Reference scan: 14 Keenable calls + 25k/4k tokens = **$0.191** | "about", it is measured per scan and varies a little |
| **"About 84% gross margin on a $4.99 unlock"** | Same telemetry: ($4.99 − Creem 3.9% + $0.40 − $0.19) / $4.99 = **84.3%** | Margin is *after* Creem's fee |
| **"$4.99 per dossier, $29 a month for Pro"** | Creem Test Mode checkout + webhook (`/api/checkout`, `/api/webhook/creem`) | Pro = 15 dossiers/month |
| **"81.5% of GitHub contributions are in private repos"** | GitHub Octoverse 2025: 4.97B private vs 1.12B public contributions | Not "82%" |
| **"Built for human oversight under EU AI Act Article 14"** | SHA-256 audit certificate in the **B2B & Compliance Toolkit** (`src/lib/compliance-audit.ts`): evidence-bundle hash + certificate hash, attestations derived from the report | Never "compliant" |
| **"Fourteen engines"** | `ForensicMissionControl.tsx` (14 engines; the radar shows "Active Engines x / 14") | Not every engine fires on every scan. Say "up to fourteen" if the radar shows fewer |
| **"Corroborated against public registries: Finnish PRH, SEC EDGAR, Wayback"** | `src/lib/corporate-registries.ts`; live in the benchmark: Nokia Oyj 0112038-9, Supercell 2336509-6, HashiCorp S-1 | Registry absence is *never* a flag on its own |
| **"100% precision, zero false flags on our 15-case benchmark"** | `npx tsx scripts/eval-benchmark.ts` — re-run live 2026-12-03: **15/15 passed** (11 classification + 4 live registry lookups: PRH, SEC EDGAR, Wayback). Confusion matrix **TP 4 · FP 0 · TN 7 · FN 0** → precision 100%, recall 100%. **0/5 false flags on private engineers, 0/7 on all honest profiles.** Edge-case guardrails 25/25 | It benchmarks the deterministic timeline/registry engines, not Claude, and n=15. Never say "100% accurate" |

⛔ **Never say:** "Time Machine works" · "LARPer score" · "liar / fraud / fake person" · "AI Act compliant" · "82%" · "100% accurate" · any real private person's name.

---

## Slide 1 — Anyone can fake a track record now
- AI writes the CV, the "Harvard grad" bio and the "Founder of the Year" press release in an afternoon.
- Startups, VCs and agency buyers still sign on claims nobody checks.
- **Say (≈18 s):** "Hiring and investing still run on stories. In 2026 a story takes an afternoon to fake. LARPQ? checks every claim, and shows you the receipt."

## Slide 2 — Today's checks fail both ways
- **AI detectors:** a black-box "72% fake" score. No evidence, no appeal, and it fails the human-oversight test of the EU AI Act, Article 14.
- **GitHub stalking:** **81.5%** of contributions are private (GitHub Octoverse 2025), so honest senior engineers look empty.
- **Say:** "Detectors accuse without evidence. GitHub is blind to private work. Buyers need proof they can defend."

## Slide 3 — How LARPQ? works: 14 engines, one evidence map
1. **Extract.** Claude turns a CV, bio or LinkedIn PDF into atomic claims.
2. **14 engines in parallel**, shown live on the **radar**: **Keenable** Search + Fetch + dated search, GitHub API and commit forensics, npm/PyPI, arXiv, RDAP, Wayback, **Finnish PRH and SEC EDGAR** registries, and a 71-tech release timeline.
3. **Tier.** Tier 1 independent · Tier 2 self-published / **paid PR wire** · Tier 3 contradicts.
4. **Three buckets.** ✅ Verified · ⚪ Private, zero penalty · ❌ Contradicted. Each verdict is a node in the **Evidence Constellation**, linked to its receipts, and dated claims sit on the **Career Timeline**.
5. **Next steps.** BS-Detector interview questions, a right-to-respond email and a reference-check kit.
- **Proof it's careful:** **15/15 benchmark, 100% precision, 0/5 false flags on private engineers.**
- **Say:** "Fourteen engines check every claim in parallel: Keenable, GitHub, registries, timelines. Each verdict is a node linked to its receipts. On our 15-case benchmark: zero false flags."

## Slide 4 — Business model (Creem)
- Free teaser → **$4.99** dossier unlock → **$29/mo** Recruiter / VC Pro (15 dossiers, printable dossier, audit certificate, candidate comparison).
- **Live, not mocked:** Creem checkout + webhook unlock running on https://verifyr-phi.vercel.app.
- **~$0.19** cost per dossier, measured live per scan → **~84%** gross margin after Creem's fee.
- Buyers: startups hiring founding / AI engineers · VCs and angels vetting founders · companies vetting agencies.
- **Say:** "Free to see the problem, $4.99 to see the proof, $29 a month if you do this every week. Each dossier costs us about 19 cents."

## Slide 5 — Live demo / why us
- Mitchell ✅ → Veera ⚪ zero penalty → Alex ❌ → **Creem $4.99 checkout → webhook unlocks the dossier** → constellation + timeline → SHA-256 audit certificate.
- Why us: evidence, not scores · privacy for everyone in the search results, not just the candidate · Keenable and Creem are the core loop, not add-ons · margin from scan one.
- **Close:** "LARPQ? doesn't judge people. It checks claims."

---

## 1:30 timing

| Time | Slide | Action |
|---|---|---|
| 0:00–0:15 | 1 | Hook |
| 0:15–0:30 | 2 | Problem |
| 0:30–0:50 | 3 | How it works + benchmark line |
| 0:50–1:05 | 4 | Business model |
| 1:05–1:30 | 5 | Switch to live app (follow `docs/STAGE_RUNBOOK.md`) and close |
