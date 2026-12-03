# 5-Minute Q&A Grill — Naksh ↔ Amir

**How to run it (5 min):** Naksh reads a question, Amir answers out loud, Naksh times it.
- **Pass:** ≤ 15 s, starts with the answer, uses the exact number, no banned words.
- **Fail:** goes over 20 s, says "I think", or uses a banned word. Redo it once, then move on.
- Rounds 1–8 take about 30 s each, leaving 1 minute for the two hardest questions to be redone.

| # | Naksh asks (as a sceptical judge) | Amir's target answer (15 s) | Fail trap |
|---|---|---|---|
| 1 | "What does a dossier cost you, and what's your margin?" | "About 19 cents, measured live per scan: Keenable calls plus Claude tokens. On a $4.99 unlock that's about 84% gross margin after Creem's fee." | Saying 25 cents or 83% (old numbers) |
| 2 | "100% precision on 15 cases is meaningless." | "Fair, it's small. It's a guardrail, not a claim of accuracy: 15 hand-built cases, including 5 private-engineer profiles, and zero false flags. False flags are the failure that hurts real people, so we test that first." | Saying "100% accurate" |
| 3 | "Isn't this illegal under the EU AI Act?" | "Recruitment AI is high-risk, and Article 14 requires human oversight. That's our design: evidence and questions, never a decision. Every dossier ships with an audit certificate and a hash of every source." | Saying "we're compliant" |
| 4 | "You'll defame people." | "We never label people. We say 'this claim doesn't match this public source' and link it. The candidate gets a right-to-respond email before any decision, and our demo red flag is fictional." | Saying "LARPer" or "liar" |
| 5 | "My best engineer has an empty GitHub." | "That's the point. 81.5% of GitHub contributions are private, per Octoverse 2025. Private work is a neutral bucket with zero penalty, and you get a reference-check kit instead." | Saying 82% |
| 6 | "Why not just ask ChatGPT?" | "ChatGPT gives an answer; we give receipts. Every verdict is tied to a fetched source, a tier and a hash you can audit. Plus deterministic detectors, a fixed schema and payments in the loop." | Rambling about models |
| 7 | "Is Keenable really central, or just a search box?" | "Keenable is our evidence layer. Search finds sources per claim, Fetch pulls the page for the receipt and paid-PR detection. No Keenable, no receipts, no product." | Mentioning Time Machine |
| 8 | "And Creem?" | "Creem is the business: the $4.99 checkout, the webhook that unlocks the dossier, and the $29 Pro subscription with 15 dossiers a month. It's also our merchant of record, so tax is handled." | Forgetting the webhook |
| 9 | "Who actually pays?" | "Seed founders hiring a first engineer, angels before a cheque, CTOs before a $50k agency contract. $4.99 is less than five minutes of their interview time." | Saying "HR departments" |
| 10 | "What if the source is wrong?" | "Then the receipt shows it. Every source has a tier and a date, contradictions come with a question for the candidate, and a human decides." | Getting defensive |

**Lightning round (last 30 s, one line each):**
- "Moat?" → "Evidence schema plus workflow plus margin."
- "Biggest risk?" → "Source coverage. Private work is neutral by design."
- "Next step?" → "Pilot with three seed funds."

**If Amir blanks:** say "Short answer: [number]. Happy to show it in the app," then point at the screen.
