// Parser for the text of a LinkedIn "Save to PDF" profile export.
//
// The candidate uploads their own export (with consent), so we never fetch or
// scrape LinkedIn. Everything parsed here is SELF-REPORTED: it tells us what the
// candidate claims, never whether it is true.
//
// Typical text order from a PDF extractor: the sidebar first (Contact, Top Skills,
// Languages, Certifications, Honors-Awards…), then the main column (name, headline,
// location, Summary, Experience, Education), with "Page X of Y" footers anywhere.

export interface LinkedInExperience {
  role: string;
  company: string;
  dateRange?: string;
}

export interface LinkedInEducation {
  school: string;
  degree?: string;
  dateRange?: string;
}

export interface LinkedInCertification {
  name: string;
  issuer?: string;
}

export interface CertInEducationRisk {
  flagged: boolean;
  items: Array<{ school: string; degree?: string; reason: string }>;
}

export interface ParsedLinkedInPdf {
  isLinkedInPdf: boolean;
  name?: string;
  headline?: string;
  location?: string;
  currentCompany?: string;
  experiences: LinkedInExperience[];
  educations: LinkedInEducation[];
  certifications: LinkedInCertification[];
  extractedUrls: string[];
  certInEducationRisk: CertInEducationRisk;
}

const SIDEBAR_HEADERS = new Set([
  "contact",
  "top skills",
  "languages",
  "certifications",
  "licenses & certifications",
  "honors-awards",
  "honors & awards",
  "publications",
  "patents",
  "volunteer experience",
]);
const MAIN_HEADERS = new Set(["summary", "experience", "education"]);

const MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)";
const DATE_LINE = new RegExp(
  `^(?:${MONTH}\\s+)?\\d{4}\\s*[-–]\\s*(?:Present|(?:${MONTH}\\s+)?\\d{4})(?:\\s*\\(.*\\))?$`,
  "i"
);
const DURATION_LINE = /^(?:less than a year|\d+\s+years?(?:\s+\d+\s+months?)?|\d+\s+months?)$/i;
const PAGE_LINE = /^page\s+\d+\s+of\s+\d+$/i;
const LOCATION_LIKE = /,|\b(area|remote|finland|metropolitan|region|united states|uk|germany|sweden|helsinki|espoo)\b/i;

// Every country/region name ICU knows ("Singapore", "Vietnam", "United Arab Emirates"…),
// so a one-word location line is not mistaken for the headline.
const REGION_NAMES: Set<string> = (() => {
  const names = new Set<string>();
  try {
    const dn = new Intl.DisplayNames(["en"], { type: "region" });
    for (let i = 0; i < 26; i++) {
      for (let j = 0; j < 26; j++) {
        const code = String.fromCharCode(65 + i, 65 + j);
        try {
          const n = dn.of(code);
          if (n && n !== code) names.add(n.toLowerCase());
        } catch {
          // not a region code
        }
      }
    }
  } catch {
    // Intl.DisplayNames unavailable: LOCATION_LIKE still applies
  }
  return names;
})();

function isLocationLine(line: string | undefined): boolean {
  if (!line) return false;
  return LOCATION_LIKE.test(line) || REGION_NAMES.has(line.trim().toLowerCase());
}

function foldLine(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "linkedin.com/in/tung-tung-tung-sahur-64588b321" → "tung tung tung sahur"; vanity slugs like "mitchellh" → null. */
function slugNameWords(urls: string[]): string | null {
  for (const u of urls) {
    const m = /linkedin\.com\/in\/([^/?#\s]+)/i.exec(u);
    if (!m) continue;
    let slug = m[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {
      // keep raw
    }
    let parts = foldLine(slug).split(" ").filter(Boolean);
    if (parts.length > 1 && /\d/.test(parts[parts.length - 1])) parts = parts.slice(0, -1);
    if (parts.length >= 2) return parts.join(" ");
  }
  return null;
}

const MOOC_PATTERN =
  /\b(cs50x?|cs50p|cs50ai|coursera|edx|harvardx|mitx|udemy|udacity|nanodegree|bootcamp|boot camp|mooc|online course|certificate|certification|google career certificate|freecodecamp|codecademy|datacamp|le wagon|ironhack)\b/i;

function cleanLines(rawText: string): string[] {
  const lines = rawText
    .replace(/\r/g, "")
    .replace(/ /g, " ")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l && !PAGE_LINE.test(l) && l !== "\f");

  // Re-join URLs that the PDF wrapped: "www.linkedin.com/in/jane-" + "doe-123 (LinkedIn)".
  const joined: string[] = [];
  for (const line of lines) {
    const prev = joined[joined.length - 1];
    if (prev && /(linkedin\.com\/in\/|github\.com\/|https?:\/\/)\S*-$/i.test(prev) && /^\S+/.test(line)) {
      joined[joined.length - 1] = prev + line;
    } else {
      joined.push(line);
    }
  }
  return joined;
}

function extractUrls(lines: string[]): string[] {
  const urls = new Set<string>();
  const re = /\b((?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s()]*)?)/gi;
  for (const line of lines) {
    if (!/\.(com|org|io|dev|net|ai|me|fi|co|app|edu)\b|https?:\/\//i.test(line)) continue;
    let m: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((m = re.exec(line)) !== null) {
      const raw = m[1].replace(/[.,;]+$/, "");
      if (/@/.test(line.slice(Math.max(0, m.index - 1), m.index))) continue; // part of an email address
      if (!raw.includes("/") && !/^(www\.|https?:)/i.test(raw) && !/\.(io|dev|ai|me|app)$/i.test(raw)) continue;
      urls.add(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    }
  }
  return Array.from(urls);
}

function sectionRange(lines: string[], header: string, stopHeaders: Set<string>, from = 0): [number, number] | null {
  const start = lines.findIndex((l, i) => i >= from && l.toLowerCase() === header);
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length && !stopHeaders.has(lines[end].toLowerCase())) end++;
  return [start + 1, end];
}

function parseExperiences(lines: string[]): LinkedInExperience[] {
  const out: LinkedInExperience[] = [];
  let lastCompany = "";
  let prevDateIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    if (!DATE_LINE.test(lines[i]) || i < 1) continue;
    const role = lines[i - 1];
    let company = "";

    // A grouped company shows "Company / 3 years 2 months / Role / dates".
    const groupStart = (() => {
      for (let j = i - 2; j > prevDateIdx; j--) if (DURATION_LINE.test(lines[j])) return j;
      return -1;
    })();

    if (groupStart > 0) {
      company = lines[groupStart - 1];
    } else if (prevDateIdx === -1) {
      company = i >= 2 ? lines[i - 2] : "";
    } else {
      const between = i - 2 - prevDateIdx; // lines after previous date, before this role
      const onlyPrevLocation = between <= 0 || (between === 1 && LOCATION_LIKE.test(lines[i - 2]));
      company = onlyPrevLocation ? lastCompany : lines[i - 2];
    }

    if (company) lastCompany = company;
    out.push({ role, company: company || lastCompany, dateRange: lines[i] });
    prevDateIdx = i;
  }
  return out;
}

function parseEducations(lines: string[]): LinkedInEducation[] {
  const out: LinkedInEducation[] = [];
  const used = new Set<number>();
  const degreeLine = /·|\(\s*(?:\d{4}|[A-Z][a-z]+ \d{4})\s*[-–]\s*[^)]*\)/;

  for (let i = 0; i < lines.length; i++) {
    if (!degreeLine.test(lines[i]) || i < 1 || used.has(i - 1)) continue;
    const dateMatch = /\(([^)]*\d{4}[^)]*)\)\s*$/.exec(lines[i]);
    const degree = lines[i].replace(/\s*·?\s*\([^)]*\d{4}[^)]*\)\s*$/, "").replace(/\s*·\s*$/, "").trim();
    out.push({ school: lines[i - 1], degree: degree || undefined, dateRange: dateMatch?.[1].trim() });
    used.add(i - 1);
    used.add(i);
  }
  // Schools listed without a degree line.
  lines.forEach((l, i) => {
    if (!used.has(i) && !degreeLine.test(l) && l.length > 2) out.push({ school: l });
  });
  return out;
}

function parseCertifications(lines: string[]): LinkedInCertification[] {
  return lines.map((l) => {
    const m = /^(.*?)\s+(?:[-–—|]|by)\s+(.+)$/.exec(l);
    return m ? { name: m[1].trim(), issuer: m[2].trim() } : { name: l };
  });
}

export function detectCertInEducation(educations: LinkedInEducation[]): CertInEducationRisk {
  const items = educations
    .filter((e) => MOOC_PATTERN.test(`${e.school} ${e.degree ?? ""}`))
    .map((e) => {
      const hit = MOOC_PATTERN.exec(`${e.school} ${e.degree ?? ""}`)?.[0] ?? "certificate";
      return {
        school: e.school,
        degree: e.degree,
        reason: `"${hit}" is an online course or certificate listed under Education. It belongs under Licenses & Certifications and is not a degree.`,
      };
    });
  return { flagged: items.length > 0, items };
}

export function parseLinkedInPdfText(rawText: string): ParsedLinkedInPdf {
  const lines = cleanLines(rawText);
  const lower = lines.map((l) => l.toLowerCase());
  const extractedUrls = extractUrls(lines);

  const hasExperience = lower.includes("experience");
  const linkedInMarkers =
    /page \d+ of \d+/i.test(rawText) ||
    lower.includes("top skills") ||
    /\(linkedin\)/i.test(rawText) ||
    extractedUrls.some((u) => /linkedin\.com\/in\//i.test(u));
  const isLinkedInPdf = hasExperience && linkedInMarkers;

  // Main column starts at the name: the 2–3 lines before the first main header.
  const firstMain = lower.findIndex((l) => MAIN_HEADERS.has(l));
  let name: string | undefined;
  let headline: string | undefined;
  let location: string | undefined;
  let mainStart = firstMain;

  // Best anchor: the line that spells the LinkedIn URL slug ("tung-tung-tung-sahur-…").
  // Everything after it up to the first main header is headline (may wrap) + location.
  const slugName = slugNameWords(extractedUrls);
  let nameIdx = -1;
  if (slugName && firstMain >= 1) {
    for (let i = Math.max(0, firstMain - 6); i < firstMain; i++) {
      const f = foldLine(lines[i]);
      if (SIDEBAR_HEADERS.has(lower[i]) || f.split(" ").length < 2) continue;
      if (f === slugName || slugName.startsWith(`${f} `)) nameIdx = i;
    }
  }

  if (nameIdx >= 0) {
    name = lines[nameIdx];
    const rest = lines.slice(nameIdx + 1, firstMain);
    if (rest.length === 1) {
      if (isLocationLine(rest[0])) location = rest[0];
      else headline = rest[0];
    } else if (rest.length >= 2) {
      location = rest[rest.length - 1];
      headline = rest.slice(0, -1).join(" ");
    }
    mainStart = nameIdx;
  } else if (firstMain >= 2) {
    const a = lines[firstMain - 3];
    const b = lines[firstMain - 2];
    const c = lines[firstMain - 1];
    if (c && isLocationLine(c) && firstMain >= 3 && !SIDEBAR_HEADERS.has((a ?? "").toLowerCase())) {
      name = a;
      headline = b;
      location = c;
      mainStart = firstMain - 3;
    } else {
      name = b;
      headline = c;
      mainStart = firstMain - 2;
    }
  }

  const allHeaders = new Set([...Array.from(SIDEBAR_HEADERS), ...Array.from(MAIN_HEADERS)]);
  const expRange = sectionRange(lines, "experience", allHeaders);
  const eduRange = sectionRange(lines, "education", allHeaders);
  const experiences = expRange ? parseExperiences(lines.slice(expRange[0], expRange[1])) : [];
  const educations = eduRange ? parseEducations(lines.slice(eduRange[0], eduRange[1])) : [];

  // Certifications: sidebar section (ends at the next header or where the main column starts).
  const certifications: LinkedInCertification[] = [];
  for (const header of ["certifications", "licenses & certifications"]) {
    const idx = lower.indexOf(header);
    if (idx === -1) continue;
    let end = idx + 1;
    while (end < lines.length && !allHeaders.has(lower[end]) && (mainStart < 0 || end < mainStart || idx > mainStart)) end++;
    certifications.push(...parseCertifications(lines.slice(idx + 1, end)));
  }

  const current = experiences.find((e) => /present/i.test(e.dateRange ?? ""));
  const headlineCompany = headline && / at (.+)$/i.exec(headline)?.[1]?.trim();

  return {
    isLinkedInPdf,
    name,
    headline,
    location,
    currentCompany: current?.company ?? headlineCompany ?? undefined,
    experiences,
    educations,
    certifications,
    extractedUrls,
    certInEducationRisk: detectCertInEducation(educations),
  };
}

const URL_LABEL = /^\((?:LinkedIn|Company|Personal|Portfolio|Blog|Other|RSS Feed)\)$/i;
const EDU_DEGREE_LINE = /·\s*\(|\(\s*(?:[A-Z][a-z]+ )?\d{4}\s*[-–]/;

/**
 * Readable version of a LinkedIn PDF's text for the Bio box. Only page footers are
 * dropped; everything else stays (sidebar honors and skills are claims too):
 * wrapped URLs and their "(Company)" labels are re-joined, soft-wrapped sentences
 * are joined, and a blank line separates sections, the profile header, jobs and schools.
 */
export function cleanLinkedInText(rawText: string): string {
  const allHeaders = new Set([...Array.from(SIDEBAR_HEADERS), ...Array.from(MAIN_HEADERS)]);
  const isHeader = (l: string) => allHeaders.has(l.toLowerCase());
  const isStructural = (l: string) => isHeader(l) || DATE_LINE.test(l) || DURATION_LINE.test(l);

  const raw = cleanLines(rawText);
  // Line j opens a new entry: a role or company (a date line follows), a school or a degree line, or a URL.
  const opensEntry = (j: number) =>
    DATE_LINE.test(raw[j + 1] ?? "") ||
    DATE_LINE.test(raw[j + 2] ?? "") ||
    EDU_DEGREE_LINE.test(raw[j]) ||
    EDU_DEGREE_LINE.test(raw[j + 1] ?? "") ||
    /^(?:www\.|https?:\/\/)/i.test(raw[j]);

  const lines: string[] = [];
  for (let j = 0; j < raw.length; j++) {
    const l = raw[j];
    const prev = lines[lines.length - 1];
    if (prev && URL_LABEL.test(l)) {
      lines[lines.length - 1] = `${prev} ${l}`;
    } else if (
      prev &&
      prev.length >= 55 &&
      !/[.!?:;)]$/.test(prev) &&
      !isStructural(prev) &&
      !isStructural(l) &&
      !opensEntry(j)
    ) {
      lines[lines.length - 1] = `${prev} ${l}`; // sentence wrapped by the PDF column
    } else {
      lines.push(l);
    }
  }

  const name = parseLinkedInPdfText(rawText).name;
  const nameIdx = name ? lines.indexOf(name) : -1;
  const out: string[] = [];
  lines.forEach((l, i) => {
    const prev = lines[i - 1] ?? "";
    const startsBlock =
      isHeader(l) ||
      i === nameIdx ||
      (DATE_LINE.test(lines[i + 2] ?? "") && !isStructural(l) && !isHeader(prev)) ||
      (EDU_DEGREE_LINE.test(lines[i + 1] ?? "") && !EDU_DEGREE_LINE.test(l) && !isHeader(prev));
    if (startsBlock && out.length > 0 && out[out.length - 1] !== "") out.push("");
    out.push(l);
  });
  return out.join("\n").trim();
}
