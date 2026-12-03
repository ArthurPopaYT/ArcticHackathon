"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";

const rows: { title: string; body: React.ReactNode }[] = [
  {
    title:
      "3-Bucket Neutrality (81.5% of GitHub contributions are private — GitHub Octoverse 2025)",
    body: (
      <>
        Claims land in <em>Verified</em>, <em>Private / Unverifiable</em>{" "}
        (neutral, zero penalty), or <em>Contradicted</em>. Most real work is
        closed-source, so missing public repos never penalize a candidate;
        Verifyr generates targeted technical and reference questions instead.
      </>
    ),
  },
  {
    title: "Two-Signal Disambiguation",
    body: (
      <>
        Bare-name searches are disabled. External pages need at least 2
        independent signals (handle, anchor domain, employer, project term, or
        date) to link; single-signal matches go to neutral{" "}
        <em>Ambiguous Namesake (Skipped)</em>.
      </>
    ),
  },
  {
    title: "Tier 1 / 2 / 3 Source Independence",
    body: (
      <>
        Separates independent third-party records (Tier 1) from self-published
        or paid PR wires/advertorials (Tier 2) and active timeline or
        credential contradictions (Tier 3).
      </>
    ),
  },
  {
    title: "EU AI Act Art. 14 Human-in-the-Loop Design",
    body: (
      <>
        Built for human oversight under EU AI Act Art. 14: no opaque
        &ldquo;LARP score&rdquo;, no biometric face recognition, no authwall
        scraping. Every finding links to an auditable public receipt or a
        neutral interview question, and the final decision stays with a human
        reviewer.
      </>
    ),
  },
];

export default function MethodologyPanel() {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#111113] divide-y divide-zinc-800/70">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="methodology-panel-body"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left rounded-lg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
      >
        <span className="text-sm font-medium text-zinc-200">
          How Verifyr Scores (Zero Black-Box AI)
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-200 motion-reduce:transition-none ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          id="methodology-panel-body"
          className="divide-y divide-zinc-800/70"
        >
          {rows.map((row) => (
            <div key={row.title} className="px-5 py-4 space-y-1">
              <p className="text-sm font-medium text-zinc-200">{row.title}</p>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                {row.body}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
