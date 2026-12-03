// Demo presets. Claims were test-run against Keenable on 2026-12-03.
//
// Rules for demo data:
// - Preset 1 is a real public figure, with only public, positive, verifiable facts.
// - Presets 2 and 3 are FICTIONAL. Their names were searched on Keenable and do not
//   match a real professional. Never use a real person (or a real company) as a
//   "LARP" example: defamation risk, and that person never consented.
//   (Earlier names "Alexis Vance", "NeuralEdge AI Lab", "Jordan Ellis" and
//   "Maria Virtanen" all matched real people or companies, so they were replaced.)
// - No LinkedIn anchor URLs: LinkedIn's terms forbid automated access, and a
//   LinkedIn profile is always self-reported anyway.

export interface DemoPreset {
  id: string;
  label: string;
  description: string;
  name: string;
  anchorUrl?: string;
  handle?: string;
  companyOrOrg?: string;
  bioText?: string;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    // Expected: mostly VERIFIED.
    // Keenable: github.com/mitchellh (pinned: ghostty), hashicorp.com fireside chat,
    // en.wikipedia.org/wiki/Hashicorp, oreilly.com speaker page.
    id: "verified-builder",
    label: "Verified Public Builder",
    description:
      "Open-source founder with years of shipped, independently verifiable projects across GitHub, press, and product launches.",
    name: "Mitchell Hashimoto",
    anchorUrl: "https://github.com/mitchellh",
    handle: "mitchellh",
    companyOrOrg: "HashiCorp",
    bioText:
      "Co-founded HashiCorp in 2012. Creator of Vagrant, Packer, Terraform, Vault, Consul, and Nomad. " +
      "Now building Ghostty, an open-source terminal emulator. Active open-source contributor and conference speaker.",
  },
  {
    // Expected: PRIVATE_UNVERIFIABLE, zero penalty.
    // The employer is real (independent source), the work is closed-source,
    // so the dossier should produce targeted technical and reference interview questions.
    id: "private-corporate",
    label: "Private Corporate Senior",
    description:
      "Fictional senior engineer in closed-source enterprise work. Demonstrates PRIVATE_UNVERIFIABLE handling with no penalty and targeted technical & reference interview questions.",
    name: "Veera Kuvitelma (fictional)",
    companyOrOrg: "Nokia",
    bioText:
      "Senior software engineer at Nokia for 8 years, working on closed-source 5G base-station firmware in C++ and Rust. " +
      "Led the migration of a latency-critical scheduler from C++ to Rust, cutting p99 latency by 30% (internal, NDA-bound). " +
      "No public GitHub; all work is proprietary. M.Sc. in Electrical Engineering.",
  },
  {
    // Expected: CONTRADICTED + SELF-REPORTED red flags.
    // - "Harvard Computer Science graduate (CS50 completion)": cs50.harvard.edu FAQ says CS50x is a
    //   free online course with a certificate, not a degree -> credential inflation.
    // - "Grand Prize, JunctionX Lisbon 2025, team QuickDeploy": the official winners page
    //   (lisbon.hackjunction.com/news/first-winners-at-junction-2025) lists BetterMeeting and an
    //   acacia-detection project; QuickDeploy is NOT FOUND -> contradicted.
    // - anchorUrl is a PR Newswire release (the page does not exist) -> paid PR wire = self-reported.
    // - "Forbes 30 Under 30" with no Forbes source -> no evidence.
    // - "Founded in 2020" on a brand-new domain -> timeline mismatch (needs Time Machine; currently 403).
    id: "paid-pr-larp",
    label: "Red Flag / Paid-PR & Timeline Mismatch",
    description:
      "Fictional profile with credential inflation, a contradicted hackathon win, a paid PR wire claim, and a backdated founding claim, designed to surface contradictions.",
    name: "Alex Larper (fictional)",
    anchorUrl:
      "https://www.prnewswire.com/news-releases/alex-larper-named-visionary-ai-founder-of-the-year-302999999.html",
    handle: "alexlarper_ai",
    companyOrOrg: "LarpStack AI (fictional)",
    bioText:
      "Harvard Computer Science graduate (CS50 completion). Founded LarpStack AI in 2020, building enterprise LLM agents for Fortune 500 clients. " +
      "Won the Grand Prize at JunctionX Lisbon 2025 with team QuickDeploy. " +
      "Named 'Visionary AI Founder of the Year' (press release via PR Newswire). Forbes 30 Under 30. " +
      "Scaled LarpStack AI to 100,000 users in 3 months.",
  },
];
