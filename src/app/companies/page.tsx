"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import CandidateCompareDemo from "@/components/CandidateCompareDemo";
import { BRAND } from "@/config/brand";
import { COGS_PER_SCAN_LABEL, grossMarginPct } from "@/config/pricing";

const marginLabel = (priceUsd: number, scans: number) =>
  `~${Math.round(grossMarginPct(priceUsd * 100, scans))}% gross margin`;

type ExpandablePlan = "team" | "business";

interface Plan {
  id: "pro" | ExpandablePlan;
  name: string;
  price: string;
  quota: string;
  features: string[];
  highlighted?: boolean;
}

const PLANS: Plan[] = [
  {
    id: "pro",
    name: "Pro",
    price: "$29/mo",
    quota: `15 verifications / mo · ${marginLabel(29, 15)}`,
    features: [
      "Printable PDF dossiers",
      "EU AI Act Art. 14 Audit Certificate",
      "Candidate comparison",
      "Right-to-respond & reference kits",
      "1 seat",
    ],
  },
  {
    id: "team",
    name: "Team",
    price: "$199/mo",
    quota: `150 verifications / mo · ${marginLabel(199, 150)}`,
    features: [
      "Everything in Pro",
      "Shared workspace dossier history",
      "Up to 5 team seats",
      "Creem metered overage billing",
    ],
    highlighted: true,
  },
  {
    id: "business",
    name: "Business",
    price: "$999/mo",
    quota: `1,000 verifications / mo · ${marginLabel(999, 1000)}`,
    features: [
      "Everything in Team",
      "Unlimited seats",
      "Batch comparison exports",
      "Dedicated audit archive",
    ],
  },
];

const ONBOARDING: Record<ExpandablePlan, { title: string; button: string; details: string }> = {
  team: {
    title: "Team Creem workspace onboarding",
    button: "Set up Team workspace",
    details: [
      `Plan: ${BRAND.name} Team — $199/mo`,
      "Included: 150 verifications / mo, up to 5 seats",
      "Billing: Creem subscription + metered overage per extra dossier",
      "Next: reply with your workspace name and seat emails to receive the Creem checkout link",
    ].join("\n"),
  },
  business: {
    title: "Enterprise Creem onboarding",
    button: "Talk to us about Business",
    details: [
      `Plan: ${BRAND.name} Business — $999/mo`,
      "Included: 1,000 verifications / mo, unlimited seats",
      "Extras: batch comparison exports, dedicated audit archive",
      "Billing: Creem annual or monthly invoice, metered overage",
      "Next: share company name, expected monthly volume and DPA contact",
    ].join("\n"),
  },
};

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      className="mt-0.5 shrink-0"
    >
      <path
        d="M2.5 6.25l2.25 2.25L9.5 3.75"
        stroke="#10b981"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function CompaniesPage() {
  const [openPlan, setOpenPlan] = useState<ExpandablePlan | null>(null);
  const [copiedPlan, setCopiedPlan] = useState<ExpandablePlan | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    []
  );

  async function copyDetails(plan: ExpandablePlan) {
    try {
      await navigator.clipboard.writeText(ONBOARDING[plan].details);
      setCopiedPlan(plan);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedPlan(null), 2000);
    } catch {
      setCopiedPlan(null);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-5 py-10 space-y-10">
      {/* Hero */}
      <section className="space-y-3 pt-2">
        <h1 className="max-w-2xl text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-50">
          Candidate verification for recruiting teams and VCs
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-zinc-400">
          Each dossier costs at most about{" "}
          <span className="font-mono tabular-nums text-zinc-200">{COGS_PER_SCAN_LABEL}</span> in compute,
          so plans are simple Creem metered subscriptions with predictable
          overage. Every report is built for human oversight under EU AI Act
          Art. 14, and NDA / private work is treated as neutral — zero penalty,
          never a red flag.
        </p>
      </section>

      {/* Pricing */}
      <section aria-labelledby="pricing-title" className="space-y-4">
        <h2 id="pricing-title" className="text-sm font-semibold tracking-tight text-zinc-100">
          Plans
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {PLANS.map((plan) => {
            const expandable = plan.id === "pro" ? null : plan.id;
            const isOpen = expandable !== null && openPlan === expandable;
            const panelId = `onboarding-${plan.id}`;
            return (
              <div
                key={plan.id}
                className={`rounded-lg border bg-[#111113] p-5 flex flex-col gap-4 ${
                  plan.highlighted ? "border-zinc-500" : "border-zinc-800"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-zinc-100">{plan.name}</h3>
                    {plan.highlighted && (
                      <span className="rounded-full border border-zinc-600 px-2 py-0.5 font-mono text-[10px] text-zinc-300">
                        Most popular
                      </span>
                    )}
                  </div>
                  <p className="text-2xl font-semibold tracking-tight text-zinc-50">
                    {plan.price}
                  </p>
                  <p className="font-mono text-[11px] text-zinc-500">{plan.quota}</p>
                </div>

                <ul className="space-y-1.5 text-xs text-zinc-300 flex-1">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <CheckIcon />
                      {f}
                    </li>
                  ))}
                </ul>

                {expandable === null ? (
                  <Link
                    href="/"
                    className="inline-flex items-center justify-center rounded-md bg-zinc-100 px-3 py-2 text-xs font-medium text-zinc-900 hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#111113]"
                  >
                    Run Scan &amp; Unlock Pro ($29/mo)
                  </Link>
                ) : (
                  <div className="space-y-3">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpenPlan(isOpen ? null : expandable)}
                      className="w-full rounded-md border border-zinc-700 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-500 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                    >
                      {isOpen ? "Hide onboarding details" : ONBOARDING[expandable].button}
                    </button>
                    {isOpen && (
                      <div
                        id={panelId}
                        className="rounded-md border border-zinc-800 bg-[#09090b] p-3 space-y-2"
                      >
                        <p className="text-xs font-medium text-zinc-200">
                          {ONBOARDING[expandable].title}
                        </p>
                        <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-zinc-400">
                          {ONBOARDING[expandable].details}
                        </pre>
                        <button
                          type="button"
                          onClick={() => copyDetails(expandable)}
                          aria-live="polite"
                          className="rounded-md border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-300 hover:border-zinc-500 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                        >
                          {copiedPlan === expandable ? "Copied" : "Copy setup details"}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Comparison demo */}
      <section aria-labelledby="compare-title" className="space-y-4">
        <div className="space-y-1">
          <h2 id="compare-title" className="text-sm font-semibold tracking-tight text-zinc-100">
            Live Demo · Multi-Candidate Comparison Matrix
          </h2>
          <p className="text-xs text-zinc-500 max-w-2xl">
            Built from three cached demo dossiers. Toggle candidates to see how
            the matrix orders evidence for review — it never ranks people.
          </p>
        </div>
        <CandidateCompareDemo />
      </section>
    </div>
  );
}
