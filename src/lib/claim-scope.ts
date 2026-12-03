// Claim and interview-question scope for lawful hiring checks.
//
// LARPQ? verifies professional claims. It must never verify or probe special-
// category personal data (GDPR Art. 9: health, religion, ethnicity, sexual
// orientation…), home location, family status, or documents a recruiter may not
// lawfully demand. The prompts ask Claude for this; these filters enforce it.

import type { ClaimCategory, InterviewQuestion } from "@/types/dossier";

const SPECIAL_CATEGORY =
  /\b(surviv(?:or|ed|ing)|diagnos\w*|illness(?:es)?|diseases?|disabilit(?:y|ies)|disabled|cancer|rabies|hiv|pregnan\w*|mental health|religio\w*|ethnic\w*|sexual orientation|gay|lesbian|marital|married|divorced|widowed)\b/i;
const RESIDENCE = /\b(?:is|are)\s+(?:based|located|living|residing)\s+in\b|\blives?\s+in\b|\bresides?\s+in\b|\bresident of\b/i;
const PROFILE_EXISTS = /\bhas\s+an?\s+(?:[\w-]+\s+){0,2}(?:profile|account|page|presence)\b|\bprofile\s+(?:exists|at)\b/i;

/**
 * True for claims LARPQ? must not verify. Only applied to category OTHER, so a
 * professional claim such as "Cancer researcher at Karolinska" (WORK) is kept.
 */
export function isOutOfScopeClaim(claim: { text: string; category: ClaimCategory }): boolean {
  if (claim.category !== "OTHER") return false;
  return SPECIAL_CATEGORY.test(claim.text) || RESIDENCE.test(claim.text) || PROFILE_EXISTS.test(claim.text);
}

const UNLAWFUL_QUESTION =
  /maiden name|pay ?stubs?|pay ?slips?|salary slips?|utility bills?|state id\b|national id\b|passport|driver'?s licen[cs]e|home address|proof of (?:address|residence|residency)|medical (?:history|records?|provider|details)|treating (?:physician|doctor)|physician or hospital|treatment protocol|your (?:illness|diagnosis|condition)|disabilit|pregnan|marital|religio|sexual orientation|immigration status|visa status|citizenship|ethnic/i;

/** True for interview questions a recruiter should not ask (special-category data, ID/financial documents). */
export function isUnlawfulInterviewQuestion(q: Pick<InterviewQuestion, "question" | "whatToListenFor">): boolean {
  return UNLAWFUL_QUESTION.test(q.question);
}
