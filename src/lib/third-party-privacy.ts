// Third-party privacy for the dossier (GDPR data minimisation).
//
// A dossier is about ONE candidate. Search results also surface other people:
// namesakes, colleagues whose LinkedIn confirms a tech stack, unrelated pages.
// None of them consented to appear in someone else's report, so:
//   1. Search results that do not carry the candidate's full name are dropped
//      from the skip list (search noise or a different name) and counted.
//   2. Remaining namesake skips keep their URL (audit hash) but show only the
//      site name; the other person's name and Claude's description of them are
//      replaced with neutral text.
//   3. Third-party LinkedIn profiles used as context evidence are retitled, and
//      the names collected from them are scrubbed from every free-text field.

import type { AtomicClaim, ScanInput, ScanSummary, SkippedSource } from "@/types/dossier";

export const NAME_WITHHELD = "[name withheld]";

const NAME_PARTICLES = new Set([
  "van", "von", "der", "den", "de", "la", "le", "da", "di", "del", "bin", "al", "el", "dos", "du",
]);

function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasFoldedWord(foldedText: string, foldedWord: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${escapeRegExp(foldedWord)}([^a-z0-9]|$)`).test(foldedText);
}

/** Lower-cased, accent-free tokens of the candidate's name, without short particles. */
export function subjectNameTokens(name: string): string[] {
  const all = fold(name ?? "").split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  const strong = all.filter((t) => t.length >= 3 && !NAME_PARTICLES.has(t));
  return strong.length > 0 ? strong : all;
}

export function urlWords(url: string): string {
  let u = url;
  try {
    u = decodeURIComponent(url);
  } catch {
    // keep raw
  }
  return u.replace(/[-_/.?=&#:+%]+/g, " ");
}

/** True when any part of the candidate's name appears in the given texts. */
export function sharesAnyNameToken(name: string, texts: string[]): boolean {
  const tokens = subjectNameTokens(name);
  if (tokens.length === 0) return false;
  const text = fold(texts.join(" "));
  return tokens.some((t) => hasFoldedWord(text, t));
}

/**
 * True when the candidate's name appears as a phrase: first and last name next to
 * each other (either order, one middle initial allowed), e.g. "Veera Kuvitelma",
 * "kuvitelma-veera", "John A. Pork". "Chef John's Best Pork Tenderloin" is not.
 */
export function containsNamePhrase(name: string, texts: string[]): boolean {
  const tokens = subjectNameTokens(name);
  if (tokens.length === 0) return false;
  const text = fold(texts.join(" "));
  if (tokens.length === 1) return hasFoldedWord(text, tokens[0]);
  const first = escapeRegExp(tokens[0]);
  const last = escapeRegExp(tokens[tokens.length - 1]);
  const gap = "[^a-z0-9]+(?:[a-z]{1,2}[^a-z0-9]+)?";
  const re = new RegExp(`(^|[^a-z0-9])(?:${first}${gap}${last}|${last}${gap}${first})([^a-z0-9]|$)`);
  return re.test(text);
}

/** True when every part of the candidate's name appears in the given texts. */
export function containsFullName(name: string, texts: string[]): boolean {
  const tokens = subjectNameTokens(name);
  if (tokens.length === 0) return false;
  const text = fold(texts.join(" "));
  return tokens.every((t) => hasFoldedWord(text, t));
}

export function siteLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "unknown source";
  }
}

export function isPersonProfileUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return /(^|\.)linkedin\.com$/.test(u.hostname) && /^\/in\//.test(u.pathname);
  } catch {
    return false;
  }
}

const TITLE_SEPARATOR = /\s+[—–\-|·]\s+|\s*\|\s*/;

/** "Jane Doe — Nokia Engineer" → { person: "Jane Doe", rest: "Nokia Engineer" }. */
export function splitProfileTitle(title: string): { person: string | null; rest: string } {
  const parts = title.split(TITLE_SEPARATOR).map((p) => p.trim()).filter(Boolean);
  const head = parts[0] ?? "";
  const rest = parts
    .slice(1)
    .filter((p) => !/^linkedin$/i.test(p))
    .join(" — ");
  return { person: looksLikePersonName(head) ? head : null, rest };
}

/** 2–4 capitalised words, letters only (hyphens/apostrophes allowed), e.g. "Andrei-Florin Bencsik". */
export function looksLikePersonName(s: string): boolean {
  const words = s.trim().split(/\s+/);
  if (words.length < 2 || words.length > 4 || s.length > 60) return false;
  return words.every((w) => /^\p{Lu}[\p{Ll}'’]+(?:-\p{Lu}?[\p{Ll}'’]+)*$/u.test(w));
}

const GENERIC_NAMESAKE_DETAIL =
  "Shares part of the candidate's name, but fewer than two independent signals link it to the candidate. Not used as evidence.";

const DETERMINISTIC_DETAIL = /^(Only 1 signal matched|Name-only match)/;

export function redactNamesakeSkip(s: SkippedSource): SkippedSource {
  const detail = DETERMINISTIC_DETAIL.test(s.detail) ? s.detail : GENERIC_NAMESAKE_DETAIL;
  return {
    ...s,
    title: `${siteLabel(s.url)} · possible namesake (name withheld)`,
    detail: `${detail} The other person's name is withheld (GDPR data minimisation).`,
  };
}

export interface PrivacyInput {
  claims: AtomicClaim[];
  skippedSources: SkippedSource[];
  summary: ScanSummary;
}

export interface PrivacyResult extends PrivacyInput {
  withheldNames: string[];
}

/**
 * Apply the three rules above. `snippetByUrl` lets search-result snippets count
 * as evidence that a skipped page really carries part of the candidate's name.
 */
export function applyThirdPartyPrivacy(
  input: Pick<ScanInput, "name" | "anchorUrl" | "companyOrOrg">,
  data: PrivacyInput,
  snippetByUrl: Map<string, string> = new Map()
): PrivacyResult {
  const name = input.name ?? "";
  const anchor = (input.anchorUrl ?? "").trim();
  const protectedTokens = new Set([
    ...subjectNameTokens(name),
    ...subjectNameTokens(input.companyOrOrg ?? ""),
  ]);
  const withheld = new Set<string>();

  const collect = (person: string | null) => {
    if (!person) return;
    if (fold(person) === fold(name)) return;
    withheld.add(person);
  };

  // 1 + 2: skip list.
  let unrelated = 0;
  const skippedSources: SkippedSource[] = [];
  for (const s of data.skippedSources) {
    if (s.reason !== "AMBIGUOUS_NAMESAKE") {
      skippedSources.push(s);
      continue;
    }
    if (isPersonProfileUrl(s.url)) collect(splitProfileTitle(s.title).person);
    const carriesName = containsNamePhrase(name, [s.title, urlWords(s.url), snippetByUrl.get(s.url) ?? ""]);
    if (!carriesName) {
      unrelated++;
      continue;
    }
    skippedSources.push(redactNamesakeSkip(s));
  }

  // 3: third-party LinkedIn profiles inside evidence.
  const claims = data.claims.map((c) => ({
    ...c,
    evidence: c.evidence.map((e) => {
      if (!isPersonProfileUrl(e.url) || e.url.trim() === anchor) return e;
      if (containsFullName(name, [e.title, urlWords(e.url)])) return e;
      const { person, rest } = splitProfileTitle(e.title);
      collect(person);
      return {
        ...e,
        title: rest ? `${rest} · LinkedIn (name withheld)` : "LinkedIn profile of another professional (name withheld)",
      };
    }),
  }));

  // Build scrub patterns: full names first, then distinctive surnames.
  const patterns: RegExp[] = [];
  const names = Array.from(withheld).sort((a, b) => b.length - a.length);
  for (const n of names) patterns.push(new RegExp(`(?<![\\p{L}])${escapeRegExp(n)}(?![\\p{L}])`, "gu"));
  for (const n of names) {
    const parts = n.split(/\s+/);
    const surname = parts[parts.length - 1];
    if (surname.length < 4) continue;
    if (protectedTokens.has(fold(surname))) continue;
    patterns.push(new RegExp(`(?<![\\p{L}])${escapeRegExp(surname)}(?![\\p{L}])`, "gu"));
  }

  const scrub = (text: string | undefined): string | undefined => {
    if (!text || patterns.length === 0) return text;
    let out = text;
    for (const p of patterns) out = out.replace(p, NAME_WITHHELD);
    return out.replace(
      /\[name withheld\](?:\s*(?:,|and|&)\s*\[name withheld\])+/g,
      "[names withheld]"
    );
  };

  const scrubbedClaims = claims.map((c) => ({
    ...c,
    summary: scrub(c.summary) ?? c.summary,
    evidence: c.evidence.map((e) => ({
      ...e,
      title: scrub(e.title) ?? e.title,
      snippet: scrub(e.snippet) ?? e.snippet,
      tierReason: scrub(e.tierReason) ?? e.tierReason,
    })),
    interviewQuestions: c.interviewQuestions.map((q) => ({
      ...q,
      question: scrub(q.question) ?? q.question,
      whatToListenFor: scrub(q.whatToListenFor) ?? q.whatToListenFor,
    })),
    timeMachineDiff: c.timeMachineDiff
      ? { ...c.timeMachineDiff, summary: scrub(c.timeMachineDiff.summary) ?? c.timeMachineDiff.summary }
      : c.timeMachineDiff,
  }));

  const summary: ScanSummary = {
    ...data.summary,
    headline: scrub(data.summary.headline) ?? data.summary.headline,
    overallNote: scrub(data.summary.overallNote) ?? data.summary.overallNote,
    namesakeSkippedCount: skippedSources.filter((s) => s.reason === "AMBIGUOUS_NAMESAKE").length,
    loginGatedSkippedCount: skippedSources.filter((s) => s.reason === "LOGIN_GATED").length,
    unrelatedResultsFiltered: (data.summary.unrelatedResultsFiltered ?? 0) + unrelated,
  };

  return { claims: scrubbedClaims, skippedSources, summary, withheldNames: names };
}
