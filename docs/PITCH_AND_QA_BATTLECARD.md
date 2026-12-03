# Verifyr — Pitch & Q&A Battlecard (for Amir) · v1 (superseded)

> ⚠️ **Superseded by `docs/FINAL_PITCH_DECK.md`** (live-app numbers: ~$0.19 COGS / ~84% margin, Mitchell / Veera / Alex presets).
> Keep this file only for the extra Q&A answers below; where numbers differ, the final deck wins.

> **1:30 live pitch · 5 slides · ~18 s per slide.** Numbers below are the only ones to say on stage.
> Demo people: **Linus Torvalds** (real, public facts only) · **Maria Virtanen (fictional)** · **Alex Larper (fictional)** — always say "fictional".

## Numbers we can defend

| Number | Say it as | Source / basis |
|---|---|---|
| **81.5%** | "81.5% of GitHub contributions happen in private repos." | GitHub Octoverse 2025: 4.97B private vs 1.12B public contributions (Sep 2024–Aug 2025) |
| **~$0.25** | "About 25 cents to produce a dossier." | Keenable calls + Claude Sonnet per scan (team estimate, $0.20–0.25) |
| **~83%** | "About 83% gross margin on a $4.99 unlock." | $4.99 − Creem fee (3.9% + $0.40 ≈ $0.59) − ~$0.25 COGS ≈ $4.15 |
| **$4.99 / $29** | "Free teaser, $4.99 per dossier, $29 a month for Pro." | Creem Test Mode products |
| **Dec 2027** | "EU AI Act hiring obligations apply from December 2027." | Digital Omnibus postponed Annex III high-risk obligations to 2 Dec 2027 |

⛔ **Do NOT say:** "Time Machine" (403 on our key — say "historical check" only if the UI shows it) · "82%" · "AI Act compliant" · "detects liars" · any real private person's name.

---

## The 5 slides

### Slide 1 — Anyone can fake a track record now
- AI writes the CV, the "Harvard grad" bio and the "Founder of the Year" press release in an afternoon.
- Startups, VCs and agency buyers write cheques on claims nobody checks.
- **Say:** "Hiring and investing still run on stories. In 2026 a story takes an afternoon to fake. Verifyr checks every claim — and shows you the receipt."

### Slide 2 — Today's checks fail both ways
- **AI detectors:** a black-box "72% fake" score — no evidence, no appeal, GDPR exposure.
- **GitHub stalking:** 81.5% of contributions are private (Octoverse 2025) — honest senior engineers look empty.
- **Say:** "Detectors accuse without evidence. GitHub is blind to private work. Buyers need proof they can defend."

### Slide 3 — How Verifyr works
1. **Extract** — Claude turns a CV/bio into atomic claims.
2. **Search & fetch** — **Keenable** finds independent sources for each claim.
3. **Tier the evidence** — Tier 1 independent · Tier 2 self-published / **paid PR wire** · Tier 3 contradicts.
4. **3 buckets** — ✅ Verified · ⚪ Private (zero penalty) · ❌ Contradicted — every verdict has a receipt.
5. **BS-Detector questions** — targeted interview questions for every private or contradicted claim.
- **Say:** "Claims in, receipts out — and the questions to ask next."

### Slide 4 — Business model (Creem)
- Free teaser → **$4.99** one-time dossier unlock → **$29/mo** Recruiter / VC Pro (credits, printable dossier, candidate comparison).
- **~$0.25** cost per dossier → **~83%** gross margin per unlock.
- Customers: startups hiring founding/AI engineers · VCs & angels vetting founders · companies vetting agencies.
- **Say:** "Free to see the problem, $4.99 to see the proof, $29 a month if you do this every week."

### Slide 5 — Live demo / why us
- Linus ✅ → Maria ⚪ zero penalty → Alex ❌ → **Creem $4.99 checkout → webhook unlocks dossier** → print / compare.
- Why us: evidence not scores · both sponsors in the core loop · margin from day one.
- **Close:** "Verifyr doesn't judge people. It checks claims."

---

## 12 toughest judge questions — 15-second answers

**1. "Isn't this illegal under the EU AI Act?"**
Recruitment AI is high-risk under Annex III, with obligations from December 2027. Those rules ask for transparency, documentation and human oversight — exactly our design. We output evidence and questions, never a decision, and every finding is reproducible. We say "built for oversight," not "compliant."

**2. "What about GDPR — you're profiling people."**
Article 22 restricts decisions based *solely* on automated processing. We never decide; a human does. Article 15 gives people the right to know the logic — our logic is a list of public URLs. We process only public sources and the CV the candidate submitted.

**3. "Isn't calling someone a LARPer defamation?"**
We never label people. We say "this claim is contradicted by this source" and link the source. Truth with a receipt is the strongest defence. The wording is always "not proof of misrepresentation — ask the candidate." Our demo LARP is a fictional person.

**4. "Most engineers' work is private. Doesn't this punish them?"**
It's the opposite — that's our core design. 81.5% of GitHub contributions are private (Octoverse 2025). Private claims go to a neutral bucket with zero penalty and get interview questions instead. Maria in our demo shows exactly that.

**5. "Why couldn't I just ask ChatGPT?"**
ChatGPT gives you an answer; we give you receipts. Every verdict is tied to a fetched source and a tier, and it's repeatable for an audit. Add deterministic detectors (paid-PR wires, MOOC-as-degree), a fixed three-bucket schema and payments built in. A chat window can't be your vetting system of record.

**6. "Why is Keenable central and not just a search box?"**
Keenable is our evidence layer. Search finds independent sources per claim, Fetch pulls the actual page for the receipt, and that powers tiering and paid-PR detection. Without Keenable there are no receipts, and without receipts there is no product.

**7. "Why is Creem central?"**
Creem is how the product makes money and unlocks content. The checkout sells the $4.99 dossier, the webhook flips it from teaser to full report, and the Pro subscription meters credits. Creem is merchant of record, so tax and invoicing are handled from day one.

**8. "Walk me through unit economics."**
About $0.25 to produce a dossier with Keenable and Claude. Creem takes 3.9% plus $0.40, about $0.59 on $4.99. That leaves about $4.15 gross profit, roughly 83%. Pro at $29 pushes the fixed fee down to around 5%.

**9. "Who actually pays $4.99?"**
A seed founder hiring a first engineer, an angel before a cheque, a CTO before signing a $50k agency contract. $4.99 is less than five minutes of their interview time. Firms doing this weekly move to $29 a month.

**10. "What if the sources are wrong or out of date?"**
Then the receipt shows it. Every source carries a tier and a capture date, so the reviewer sees how strong the evidence is. Contradictions always come with a question for the candidate, never an auto-reject.

**11. "Can't a smart LARPer game this?"**
They can fake a profile, but faking independent sources is harder. Paid PR wires are tagged as self-reported, and self-published "org" sites with circular links are flagged. When evidence is thin, the questions get sharper.

**12. "What's your moat?"**
Trust plus workflow. An evidence schema buyers can defend, deterministic detectors, a printable dossier and a candidate-comparison view for Pro. Every dossier makes the detectors better, and the payment loop is already live.

---

## Fallbacks if the demo breaks
- **Keenable slow:** "This runs live against Keenable; here's the dossier from the same scan 5 minutes ago." Open a saved report.
- **Creem checkout fails:** "Test Mode sometimes lags, so here's the webhook result." Open the unlocked report.
- **A judge asks about a real person:** "We only demo public facts or fictional profiles, by design."
