# Hackiterate Submission — copy-paste

**Project name:** LARPQ?

**Tagline (≤ 100 chars):** AI Proof-of-Work verification: every claim checked, every verdict with a receipt.

**Repo:** https://github.com/ArthurPopaYT/ArcticHackathon
**Live app:** https://verifyr-phi.vercel.app
**Demo video:** [PASTE YOUTUBE LINK]

---

## Description (paste this block)

In 2026 a résumé, a "Harvard grad" bio and a "Founder of the Year" press release take an afternoon to fake, and AI detectors answer with a black-box "72% fake" score nobody can defend. LARPQ? checks claims, not people.

Paste a profile, CV or LinkedIn PDF. Claude splits it into atomic claims, and **14 verification engines** run in parallel, shown live on an interactive radar. They include **Keenable Search, Fetch and dated search**, GitHub commit forensics, npm/PyPI, arXiv, RDAP, Wayback, the Finnish PRH and SEC EDGAR registries, and a 71-tech release timeline. Every claim lands in one of three buckets, each with a receipt: ✅ Verified, ⚪ Private or ❌ Contradicted. The unlocked dossier draws it all as an **Evidence Constellation** (claims linked to their sources) and a **Career Timeline** that catches impossible dates.

**Zero-penalty neutrality:** 81.5% of GitHub contributions are private (GitHub Octoverse 2025), so private work never counts against anyone. On our 15-case benchmark, LARPQ? flagged **0 of 5 private engineers and 0 of 7 honest profiles** (15/15 passed, 100% precision).

**Creem runs the business, live on Vercel:** a free teaser, a **$4.99** dossier unlock through Creem checkout whose webhook unlocks the report, and **$29/mo** Recruiter/VC Pro. Each dossier costs about **$0.19**, measured live per scan, for **~84% gross margin** after Creem's fee.

**Privacy and oversight:** every dossier ships with a **SHA-256 audit certificate** built for human oversight under EU AI Act Article 14. Namesakes are never attributed to the candidate. Pro adds interview questions, a right-to-respond email, a reference-check kit and a PII-redacted share copy. LARPQ? never scores or rejects anyone; a human decides.

> **If `nghia/dossier-privacy` is merged and deployed before submitting**, replace "Namesakes are never attributed to the candidate." with:
> "Other people who show up in search results, such as namesakes and colleagues, have their names withheld everywhere in the dossier, and their links are stored only as hashes."

---

## Short version (if the form caps at ~500 characters)

LARPQ? checks claims, not people. 14 engines (Keenable Search + Fetch, GitHub, PRH/SEC registries, timeline) verify each claim: Verified, Private (zero penalty) or Contradicted, shown as an evidence constellation and career timeline. Live Creem checkout: $4.99 unlock via webhook, $29/mo Pro. ~$0.19 per dossier, ~84% margin. 15/15 benchmark, 0 false flags. SHA-256 audit certificate for EU AI Act Art. 14. Live: verifyr-phi.vercel.app

---

## Pre-submit checklist (Arthur / Amir, before 17:30)
- [ ] Repo is **public** and `main` builds on Vercel
- [ ] No `.env.local` or keys in the repo (`git log -p | findstr /i "sk-ant creem_ whsec_"` returns nothing)
- [ ] YouTube video is **Public or Unlisted** (not Private) and ≤ 2:00
- [ ] Live link https://verifyr-phi.vercel.app opens in an incognito window, and one $4.99 Test Mode checkout unlocks a dossier
- [ ] Privacy sentence matches what's deployed (see the note under the description)
- [ ] Both sponsor names spelled **Keenable** and **Creem**
