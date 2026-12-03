# 🎯 AMIR'S 1-PAGE CHEAT SHEET (read this, then pitch)

**Live:** https://verifyr-phi.vercel.app · **Card:** `4242 4242 4242 4242`, any future date, any CVC · **Say "fictional"** for Veera and Alex.
**Numbers:** $0.19 per dossier · 84% margin · $4.99 / $29 a month · 81.5% private (Octoverse 2025) · 15/15 benchmark, 0 false flags · 14 engines · EU AI Act Art. 14.
**Never say:** "Time Machine works" · "compliant" · "100% accurate" · "liar / fraud / LARPer score" · "82%".

### A. Round 1: 90-second spoken script (≈205 words)

Pre-open 3 tabs: **Mitchell**, **Veera**, **Alex (teaser, not unlocked)**. On-screen cue → *what you say*.

| Time | On screen | Say |
|---|---|---|
| 0:00 | Home page | "In 2026, a résumé, a Harvard degree and a Founder-of-the-Year press release take an afternoon to fake. AI detectors answer with a black-box score nobody can defend. LARPQ? checks claims, not people." |
| 0:15 | Mitchell tab → open **Agent log** (radar) | "Fourteen engines run in parallel: Keenable search and fetch, GitHub forensics, Finnish and SEC registries, a tech-release timeline." |
| 0:27 | Mitchell verdicts | "Mitchell Hashimoto, a real public builder: every claim verified, every verdict linked to an independent source." |
| 0:35 | Veera tab → **Private · Neutral** | "Veera is fictional, a closed-source Nokia engineer. 81.5 percent of GitHub work is private, so private means zero penalty. On our fifteen-case benchmark: zero false flags." |
| 0:50 | Alex tab → **Get Full Dossier — $4.99** → Creem → test card | "Alex is fictional too. The free teaser shows trouble; one $4.99 Creem checkout, live, and the webhook unlocks everything." |
| 1:05 | **Evidence Constellation**, then **Timeline** | "Every claim is a node wired to its receipts: the Harvard degree is a free online course, the hackathon win isn't on the official winners page. Alex gets a fair right-to-respond email, not an accusation." |
| 1:15 | **B2B & Compliance Toolkit** → certificate hash | "Namesakes are never pinned on the candidate, and each dossier ships with a SHA-256 audit certificate for EU AI Act human oversight." |
| 1:23 | Look at the judges | "Keenable finds the evidence, Creem gets us paid. Nineteen cents to make, eighty-four percent margin, $29 a month for recruiters and VCs. LARPQ? checks claims, not people." |

> If `nghia/dossier-privacy` is merged and deployed, the 1:15 line becomes: "Other people's names are withheld everywhere, and each dossier ships with a SHA-256 audit certificate for EU AI Act human oversight."
> **Webhook slow > 10 s?** Keep talking, then switch to the pre-unlocked Alex URL (fallback B below).

### B. 2-minute YouTube video: one-take shot list (record at 16:45)

**Setup (16:35):** Chrome incognito, 1920×1080, zoom 110%, bookmarks bar hidden, notifications off, OBS or Loom recording the browser window plus mic. Pre-run Mitchell and Veera once so the cached pages load instantly; leave **Alex locked** for the live payment. Read the VO from your phone, not the screen.

| # | Time | Shot (screen) | Action | Voice-over |
|---|---|---|---|---|
| 1 | 0:00–0:12 | Home page, hero + form | Slow scroll | "AI can fake a track record in an afternoon. Detectors give you a black-box score. LARPQ? gives you receipts." |
| 2 | 0:12–0:30 | Click **Verified Public Builder** → **Run Proof-of-Work Scan** | Radar lights up: "Active Engines x / 14" | "Fourteen engines run live: Keenable search and fetch, GitHub forensics, PRH and SEC registries, a tech-release timeline." |
| 3 | 0:30–0:40 | Mitchell result | Hover a **Tier 1 · Independent** badge | "Mitchell Hashimoto, a real public builder: verified, with every source linked." |
| 4 | 0:40–0:55 | Veera tab | Point at **Private · Neutral** | "Veera is fictional, a closed-source Nokia engineer. Private work is neutral, zero penalty. Our benchmark: zero false flags on private engineers." |
| 5 | 0:55–1:15 | Alex teaser → **Get Full Dossier — $4.99** → Creem → `4242…` → pay | Wait on "Confirming Creem payment webhook…" | "Alex is fictional. The teaser shows contradictions; one live Creem checkout, and the webhook unlocks the full dossier." |
| 6 | 1:15–1:35 | **Evidence Constellation** → click the CS50 claim; scroll to **Timeline** | Click a node, then a year | "Every claim is wired to its receipts. Harvard is actually CS50x, a free course. The hackathon win isn't on the official winners page." |
| 7 | 1:35–1:48 | **B2B & Compliance Toolkit** → certificate | Show the hash | "Namesakes are never attributed to the candidate, and every dossier ships with a SHA-256 audit certificate for EU AI Act Article 14 oversight." |
| 8 | 1:48–2:00 | Back to the top, or a title card | Hold still | "Nineteen cents per dossier, eighty-four percent margin, $4.99 or $29 a month through Creem. LARPQ? checks claims, not people." |

**One-take rules.** If a click misfires, don't stop: keep the VO going and click again. If the scan stalls more than 10 s at shot 2, switch to the cached Mitchell tab. If the webhook takes more than 15 s at shot 5, cut to the pre-unlocked Alex URL and say "here's the unlocked result". Upload as **Unlisted**, check it's under 2:00, and paste the link into `docs/HACKITERATE_SUBMISSION.md`.

---

# LARPQ? — 90-Second Stage Runbook (for Amir)

> Button labels below are copied from the current `main` UI (`ScanForm.tsx`, `TeaserSummary.tsx`, `FullDossier.tsx`).
> If Arthur renames a button, update this file — do not improvise on stage.
> **Never say "Time Machine works"** (our key returns 403). Say "historical check" only if a diff is visible on screen.

## T-15 min pre-flight (do all of it, every time)

| # | Check | Pass looks like |
|---|---|---|
| 1 | Open the deployed URL in **Chrome, one clean profile**, zoom 110 %, notifications off | Home page loads, no red config banner |
| 2 | Config banner (top of home page) | No "Keenable key missing" / "Creem key missing" warning |
| 3 | Run **all 3 presets once** and keep each report tab open | 3 tabs: Mitchell, Veera, Alex |
| 4 | On Alex's tab, complete one **Creem Test Mode** checkout end-to-end | Full dossier appears after "Confirming Creem payment webhook…" |
| 5 | Copy the **unlocked Alex report URL** into a sticky note | Fallback B ready |
| 6 | Open `docs/AMIR_QA_GRILL.md` and `docs/FINAL_PITCH_DECK.md` on the second screen | Q&A ready |
| 6b | Open Alex's unlocked dossier: **Evidence Constellation** and **Chronological Proof-of-Work** timeline render; **Agent log** shows the 14-engine radar | Visuals ready |
| 7 | Phone hotspot on and paired | Fallback for venue Wi-Fi |
| 8 | Close Slack/Discord/mail; mute laptop | No pop-ups on the projector |

Creem Test Mode card: `4242 4242 4242 4242`, any future expiry, any CVC (confirm in Creem dashboard → Test Mode before the demo).

## The 90 seconds (click-by-click)

| Time | Click / action | Say (≈ words on screen-time) |
|---|---|---|
| **0:00–0:10** | Home page visible. No clicks. | "Hiring and investing still run on stories. In 2026 a story takes an afternoon to fake. LARPQ? checks every claim and shows the receipt." |
| **0:10–0:25** | Click **Verified Public Builder** → **Run Proof-of-Work Scan**. Let the agent stream run. | "A real public builder. Keenable searches and fetches independent sources: GitHub, Wikipedia, conference pages." |
| **0:25–0:32** | Point at ✅ **Verified** and the **Tier 1 · Independent** badges. | "Every claim verified, every verdict linked to its source." |
| **0:32–0:42** | Switch to the pre-run **Private Corporate Senior** tab (Veera, fictional). Point at **Private / Unverifiable (Neutral)**. | "Closed-source Nokia engineer, fictional. 81.5 % of GitHub contributions are private, so this is neutral: zero penalty, and she gets interview questions instead." |
| **0:42–0:50** | Switch to the **Red Flag / Paid-PR & Timeline Mismatch** tab (Alex, fictional). Teaser shows contradicted counts with details locked. | "Alex is fictional. The free teaser shows trouble but hides the receipts." |
| **0:50–1:05** | Click **Get Full Dossier — $4.99** → Creem checkout → test card → pay. Wait for "Confirming Creem payment webhook…". | "One Creem checkout. The webhook fires and unlocks the full dossier." |
| **1:05–1:18** | Scroll to the CS50 claim, the JunctionX claim and the **Tier 2 · Self / Paid Authority** badge. | "'Harvard graduate' is CS50x, a free online course. QuickDeploy isn't on the official winners page. The award is a paid press release." |
| **1:18–1:25** | Scroll to **Interview Questions**, then click **Print / Save PDF**. | "Claude writes the questions to ask next. A human decides; we never score people." |
| **1:25–1:30** | Look at the judges. | "Free teaser, $4.99 a dossier, $29 a month for recruiters and VCs, about 19 cents to make. LARPQ? checks claims, not people." |

**Optional, if ahead of time at 1:18:** open **B2B & Compliance Toolkit** (bottom of the full dossier) to show the audit-certificate hash. Say: "Every dossier ships with an audit certificate built for human oversight under EU AI Act Article 14." If it's slow, skip it and mention it in Q&A.

Numbers on stage must match `docs/FINAL_PITCH_DECK.md` (≈ $0.19 COGS, ≈ 84% margin).

## Fallback plan (decide in 3 seconds, never apologise twice)

| Symptom | Do this | Say |
|---|---|---|
| **A. Live scan stalls > 10 s** | Switch to the pre-run tab of the same preset. | "Here's the same scan from five minutes ago." |
| **B. Creem checkout fails / webhook > 15 s** | Open the **unlocked Alex URL** from the sticky note. | "Test Mode can lag; here's the webhook result from our pre-flight run." |
| **C. Keenable rate-limit or empty results** | Use pre-run tabs only for the rest of the demo. | "Results are cached from our pre-flight." |
| **D. Wi-Fi drops** | Phone hotspot, refresh the tab you're on. | (Keep talking through the current slide.) |
| **E. Site completely down** | Show the 2-min YouTube video at 0:20, muted, and narrate. | "Here's the recorded run." |
| **F. Wrong output on screen (e.g. Mitchell flagged)** | Do not defend it. Move to Alex. | "Every verdict is reviewable by a human, which is exactly the point." |
| **G. Judge asks about a real person** | Decline. | "We only demo public facts or fictional profiles, by design." |

## Words that must never be said on stage

"LARPer score", "liar", "fraud", "fake person", "AI Act compliant", "82 %", "Time Machine works", any real private person's name.

## After the pitch (30 s)

1. Leave the unlocked Alex dossier on screen for Q&A.
2. Battlecard Q&A answers: 15 seconds each, then stop talking.
3. Note every question you could not answer and send it to the team chat for the video.
