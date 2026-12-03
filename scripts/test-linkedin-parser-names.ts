// Name / headline / location extraction from LinkedIn "Save to PDF" text.
// Regression: a one-word location ("Singapore") shifted every field by one line,
// so the headline became the candidate's name.
//
// Run:   npx tsx scripts/test-linkedin-parser-names.ts

import assert from "node:assert/strict";
import { parseLinkedInPdfText } from "../src/lib/linkedin-parser";

let pass = 0;
let fail = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    pass++;
    console.log(`PASS  ${name}`);
  } catch (e) {
    fail++;
    console.log(`FAIL  ${name}\n      ${(e as Error).message}`);
  }
}

const TUNG = `Contact
www.linkedin.com/in/tung-tung-
tung-sahur-64588b321 (LinkedIn)
Top Skills
Gooning
Fortnite
Improvisational Comedy
tung tung tung sahur
tung tung tung tung tung tung tung tung tung sahur
Singapore
Experience
Self Employed
Divorce Lawyer
November 2019 - Present (7 years 2 months)
Ohio, United States
Education
Streamer University
Bachelor of Arts, Fortnite · (July 2024 - June 2028)
Page 1 of 1`;

const PORK = `Contact
www.linkedin.com/in/john-
pork-047a4933a (LinkedIn)
Top Skills
Frying
Hibachi
Cooking
John Pork
Driven caller and brave rabies survivor
United States
Experience
Google
Caller
Benihana
Hibachi Chef
January 2025 - Present (2 years)
Page 1 of 1`;

// No URL slug to anchor on: must still read "Singapore" as the location.
const SG_NO_SLUG = `Contact
jane.tan@example.com
Top Skills
Kotlin
Go
Kubernetes
Jane Tan
Senior Software Engineer at Grab
Singapore
Experience
Grab
Senior Software Engineer
March 2021 - Present (5 years 10 months)
Page 1 of 1`;

// Long headline wrapped over two lines, slug anchors the name.
const WRAPPED = `Contact
www.linkedin.com/in/veera-
kuvitelma-1a2b3c (LinkedIn)
Top Skills
Rust
C++
5G
Veera Kuvitelma
Senior Software Engineer at Nokia | 5G base-station firmware in
C++ and Rust
Espoo, Uusimaa, Finland
Experience
Nokia
Senior Software Engineer
January 2017 - Present (9 years 11 months)
Page 1 of 1`;

// Vanity slug without the name ("mitchellh"): old 3-line rule still applies.
const VANITY = `Contact
www.linkedin.com/in/mitchellh (LinkedIn)
Top Skills
Go
Zig
Terraform
Mitchell Hashimoto
Building Ghostty
Los Angeles, California, United States
Experience
Ghostty
Founder
January 2023 - Present (3 years 11 months)
Page 1 of 1`;

test("tung tung tung sahur: name from slug, Singapore is the location", () => {
  const p = parseLinkedInPdfText(TUNG);
  assert.equal(p.name, "tung tung tung sahur");
  assert.equal(p.headline, "tung tung tung tung tung tung tung tung tung sahur");
  assert.equal(p.location, "Singapore");
  assert.equal(p.currentCompany, "Self Employed");
});

test("John Pork: name, headline, location", () => {
  const p = parseLinkedInPdfText(PORK);
  assert.equal(p.name, "John Pork");
  assert.equal(p.headline, "Driven caller and brave rabies survivor");
  assert.equal(p.location, "United States");
});

test("no slug: one-word country is recognised as location", () => {
  const p = parseLinkedInPdfText(SG_NO_SLUG);
  assert.equal(p.name, "Jane Tan");
  assert.equal(p.headline, "Senior Software Engineer at Grab");
  assert.equal(p.location, "Singapore");
});

test("wrapped headline joined, location last", () => {
  const p = parseLinkedInPdfText(WRAPPED);
  assert.equal(p.name, "Veera Kuvitelma");
  assert.equal(p.headline, "Senior Software Engineer at Nokia | 5G base-station firmware in C++ and Rust");
  assert.equal(p.location, "Espoo, Uusimaa, Finland");
});

test("vanity slug falls back to the 3-line rule", () => {
  const p = parseLinkedInPdfText(VANITY);
  assert.equal(p.name, "Mitchell Hashimoto");
  assert.equal(p.headline, "Building Ghostty");
  assert.equal(p.location, "Los Angeles, California, United States");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
