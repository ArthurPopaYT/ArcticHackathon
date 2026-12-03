// Namesake guard: a page about someone else who shares the candidate's name is
// never evidence for or against the candidate.
//
// The two-signal partition in verifier.ts already marks such pages AMBIGUOUS,
// but the dossier evaluator (Claude) still sees every search result and can cite
// one anyway: a "Nguyen, Son" Data Science thesis on aaltodoc used as a receipt
// for a different Nguyen Son's Quantum Technology degree. Common names (most
// Vietnamese, Chinese and Korean names, "John Smith") make this frequent.
//
// After evaluation, an evidence item is removed from its claim when
//   (a) the candidate has a common surname, its URL failed the two-signal rule
//       AND it carries the candidate's full name (a person page about a
//       namesake), or
//   (b) the evaluator itself wrote that it is a different person or a
//       name-only match.
// Rule (a) is limited to common surnames: for a rare name ("Mitchell
// Hashimoto") a page carrying the full name is almost always the same person,
// so a single-signal receipt there is kept.
// Pages that do not name the candidate at all are kept: an official FAQ or a
// winners list can contradict a claim without being about a person.
// Removed items move to skippedSources as AMBIGUOUS_NAMESAKE, where
// applyThirdPartyPrivacy withholds the other person's name.

import type {
  AtomicClaim,
  EvidenceItem,
  ScanInput,
  SkippedSource,
} from "@/types/dossier";
import { containsFullName, urlWords } from "@/lib/third-party-privacy";

const OTHER_PERSON_PATTERNS: RegExp[] = [
  /\b(distinct|different|another|separate|unrelated)\s+(named\s+)?(individual|person|people|academic|researcher|professional|profile|author)\b/i,
  /\bnot\s+(the\s+)?(same\s+person|subject|candidate)\b/i,
  /\b(single|one)[- ]signal\b/i,
  /\b(single|only a)\s+name\s+match\b/i,
  /\bname[- ]only\s+match\b/i,
  /\bcannot\s+(be\s+)?(confirm(ed)?|link(ed)?|attribut(e|ed))\b[^.]{0,40}\b(subject|candidate|identity)\b/i,
];

// Surnames shared by millions of people: a full-name match on a page says
// little about identity. Folded to ASCII lowercase.
const COMMON_SURNAMES = new Set([
  // Vietnamese
  "nguyen", "tran", "le", "pham", "hoang", "huynh", "phan", "vu", "vo", "dang",
  "bui", "do", "ho", "ngo", "duong", "ly", "dinh", "trinh", "truong", "lam",
  // Chinese
  "wang", "li", "zhang", "liu", "chen", "yang", "huang", "zhao", "wu", "zhou",
  "xu", "sun", "ma", "zhu", "hu", "guo", "he", "lin", "gao", "luo", "wong", "chan",
  // Korean
  "kim", "lee", "park", "choi", "jung", "jeong", "kang", "cho", "yoon", "jang", "lim", "shin",
  // Japanese
  "sato", "suzuki", "takahashi", "tanaka", "watanabe", "ito", "yamamoto", "nakamura", "kobayashi", "kato",
  // South Asian
  "kumar", "singh", "sharma", "patel", "gupta", "shah", "khan", "ali", "ahmed",
  // English / Spanish
  "smith", "johnson", "williams", "brown", "jones", "garcia", "miller", "davis",
  "rodriguez", "martinez", "hernandez", "lopez", "gonzalez", "wilson", "anderson",
  // Finnish
  "korhonen", "virtanen", "makinen", "nieminen", "makela", "hamalainen", "laine",
  "heikkinen", "koskinen", "jarvinen",
]);

function foldAscii(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

export function hasCommonSurname(name: string): boolean {
  return foldAscii(name ?? "")
    .split(/[^a-z]+/)
    .some((t) => t.length >= 2 && COMMON_SURNAMES.has(t));
}

export const NAMESAKE_NEUTRAL_SUMMARY =
  "Public results under this name belong to other people with the same or a similar name. " +
  "None links to the candidate through two independent signals, so none is used. " +
  "Neutral, zero penalty.";

const NAMESAKE_SKIP_DETAIL =
  "Mentions the candidate's name, but fewer than two independent signals link it to the candidate. " +
  "Not used as evidence.";

export function normalizeEvidenceUrl(url: string): string {
  try {
    const u = new URL(url.trim());
    const path = u.pathname.replace(/\/+$/, "");
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${path}${u.search}`;
  } catch {
    return url.trim().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "").toLowerCase();
  }
}

export function declaresOtherPerson(e: Pick<EvidenceItem, "title" | "snippet" | "tierReason">): boolean {
  const text = `${e.title ?? ""} ${e.snippet ?? ""} ${e.tierReason ?? ""}`;
  return OTHER_PERSON_PATTERNS.some((re) => re.test(text));
}

export interface NamesakeGuardResult {
  claims: AtomicClaim[];
  moved: SkippedSource[];
  removedCount: number;
  neutralizedClaims: number;
}

/**
 * @param ambiguousUrls URLs the two-signal partition did not link (any form; normalised here).
 */
export function applyNamesakeGuard(
  input: Pick<ScanInput, "name" | "anchorUrl">,
  claims: AtomicClaim[],
  ambiguousUrls: Iterable<string>
): NamesakeGuardResult {
  const ambiguous = new Set<string>();
  for (const u of ambiguousUrls) ambiguous.add(normalizeEvidenceUrl(u));
  const anchor = input.anchorUrl?.trim() ? normalizeEvidenceUrl(input.anchorUrl) : null;
  const commonName = hasCommonSurname(input.name);

  const moved: SkippedSource[] = [];
  const movedSeen = new Set<string>();
  let removedCount = 0;
  let neutralizedClaims = 0;

  const out = claims.map((claim) => {
    const kept: EvidenceItem[] = [];
    let removedHere = 0;
    for (const e of claim.evidence ?? []) {
      const key = normalizeEvidenceUrl(e.url ?? "");
      const isAnchor = anchor !== null && key === anchor;
      const namesCandidate = containsFullName(input.name, [
        e.title ?? "",
        e.snippet ?? "",
        e.tierReason ?? "",
        urlWords(e.url ?? ""),
      ]);
      const namesakePage = commonName && ambiguous.has(key) && namesCandidate;
      if (!isAnchor && (namesakePage || declaresOtherPerson(e))) {
        removedHere++;
        if (!movedSeen.has(key)) {
          movedSeen.add(key);
          moved.push({
            url: e.url,
            title: e.title,
            reason: "AMBIGUOUS_NAMESAKE",
            detail: NAMESAKE_SKIP_DETAIL,
          });
        }
        continue;
      }
      kept.push(e);
    }

    if (removedHere === 0) return claim;
    removedCount += removedHere;
    if (kept.length > 0) {
      // Keep the verdict the remaining receipts support, minus any sentence
      // that only described the namesake.
      const sentences = (claim.summary ?? "").split(/(?<=[.;])\s+/);
      const clean = sentences.filter((s) => !OTHER_PERSON_PATTERNS.some((re) => re.test(s)));
      return {
        ...claim,
        evidence: kept,
        summary: clean.length > 0 ? clean.join(" ") : claim.summary,
      };
    }

    // Nothing left: a namesake can neither verify nor contradict the candidate.
    neutralizedClaims++;
    return {
      ...claim,
      evidence: kept,
      bucket: "PRIVATE_UNVERIFIABLE" as const,
      summary: NAMESAKE_NEUTRAL_SUMMARY,
    };
  });

  return { claims: out, moved, removedCount, neutralizedClaims };
}
