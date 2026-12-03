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
    id: "verified-builder",
    label: "Verified Public Builder",
    description:
      "Open-source founder with years of shipped, independently verifiable projects across GitHub, press, and product launches.",
    name: "Mitchell Hashimoto",
    anchorUrl: "https://www.linkedin.com/in/mitchellh",
    handle: "mitchellh",
    companyOrOrg: "HashiCorp",
    bioText:
      "Co-founder of HashiCorp. Creator of Vagrant, Packer, Terraform, Vault, Consul, and Nomad. Built and shipped widely adopted open-source infrastructure tooling. Previously engineer at HashiCorp from founding through IPO. Active open-source contributor.",
  },
  {
    id: "private-corporate",
    label: "Private Corporate Senior",
    description:
      "Experienced staff engineer in closed-source enterprise work. Demonstrates PRIVATE_UNVERIFIABLE handling with no penalty and targeted technical & reference interview questions.",
    name: "Jordan Ellis",
    anchorUrl: "https://www.linkedin.com/in/jordan-ellis-staff-eng",
    handle: "jordanellis_eng",
    companyOrOrg: "Palantir Technologies",
    bioText:
      "Staff Software Engineer at Palantir Technologies. 9 years building internal data pipelines and ontology infrastructure for large-scale enterprise clients including federal agencies. Led re-architecture of core ingestion service (NDA-bound). Previously senior engineer at Lockheed Martin IS&GS. MS Computer Science, Georgia Tech. Work is entirely closed-source and subject to NDAs.",
  },
  {
    id: "paid-pr-larp",
    label: "Red Flag / Paid-PR & Timeline Mismatch",
    description:
      "Synthetic profile with credential inflation, a paid PR wire claim, and a backdated founding claim on a newly registered domain — designed to surface contradictions.",
    name: "Alexis Vance",
    anchorUrl: "https://www.linkedin.com/in/alexis-vance-ai-founder",
    handle: "alexisvanceai",
    companyOrOrg: "NeuralEdge AI Lab",
    bioText:
      "Harvard Computer Science graduate (CS50 completion). Founded NeuralEdge AI Lab in 2020, pioneering enterprise LLM solutions for Fortune 500 clients. Named 'Top 40 Under 40 AI Innovators' (press release via GlobeNewswire, 2024). NeuralEdge AI Lab featured in TechCrunch and Forbes (paid distribution). Over $12M in contracts secured since founding. Available on neuralEdgeAI.io.",
  },
];
