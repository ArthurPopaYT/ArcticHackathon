"use client";

import Link from "next/link";
import type { TeaserReport, ClaimCategory } from "@/types/dossier";
import { VerdictBadge, FlagBadge } from "@/components/EvidenceBadge";
import { BRAND } from "@/config/brand";

const categoryLabel: Record<ClaimCategory, string> = {
  WORK: "Work",
  STARTUP: "Startup",
  EDUCATION: "Education",
  OPEN_SOURCE: "Open Source",
  PRESS: "Press",
  AWARD: "Award",
  OTHER: "Other",
};

function MetricCell({
  value,
  label,
  sublabel,
}: {
  value: number;
  label: string;
  sublabel?: string;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5 py-4 px-2">
      <span className="text-2xl font-semibold text-zinc-100 tabular-nums">
        {value}
      </span>
      <span className="text-xs text-zinc-400 text-center leading-snug">
        {label}
      </span>
      {sublabel && (
        <span className="text-[10px] text-zinc-600 text-center">{sublabel}</span>
      )}
    </div>
  );
}

export default function TeaserSummary({ report }: { report: TeaserReport }) {
  const { summary, claimPreviews, skippedCounts } = report;
  const paidOrTimelineFlags =
    summary.paidAuthorityCount + summary.timelineMismatchCount;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl font-semibold text-zinc-100">
          {summary.headline}
        </h1>
        <p className="mt-1.5 text-sm text-[#A1A1AA] leading-relaxed">
          {summary.overallNote}
        </p>
        <Link
          href={`/report/${report.id}`}
          className="mt-2 inline-block text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 transition-colors"
        >
          Shareable report link →
        </Link>
      </div>

      {/* 4-column metric strip */}
      <div className="grid grid-cols-4 divide-x divide-zinc-800 rounded-lg border border-zinc-800 bg-[#111113]">
        <MetricCell value={summary.verifiedCount} label="Verified" />
        <MetricCell
          value={summary.privateUnverifiableCount}
          label="Private / Unverifiable"
          sublabel="Neutral · Zero Penalty"
        />
        <MetricCell value={summary.contradictedCount} label="Contradicted" />
        <MetricCell
          value={paidOrTimelineFlags}
          label="Paid PR / Timeline Flags"
        />
      </div>

      {/* Neutral skip note */}
      {(skippedCounts.loginGated > 0 || skippedCounts.ambiguousNamesake > 0) && (
        <p className="text-xs text-zinc-500">
          Neutral skips:{" "}
          {skippedCounts.loginGated > 0 && (
            <span className="text-zinc-400">
              {skippedCounts.loginGated} Login-Gated
            </span>
          )}
          {skippedCounts.loginGated > 0 &&
            skippedCounts.ambiguousNamesake > 0 &&
            ", "}
          {skippedCounts.ambiguousNamesake > 0 && (
            <span className="text-zinc-400">
              {skippedCounts.ambiguousNamesake} Ambiguous Namesake
            </span>
          )}{" "}
          — no penalty applied.
        </p>
      )}

      {/* Extracted Claim Previews */}
      {claimPreviews.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-zinc-300">
            Extracted Claims
          </h2>
          <div className="space-y-3">
            {claimPreviews.map((claim) => (
              <div
                key={claim.id}
                className="rounded-lg border border-zinc-800 bg-[#111113] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <VerdictBadge bucket={claim.bucket} />
                  <span className="text-xs text-zinc-500">
                    {categoryLabel[claim.category]}
                  </span>
                  {claim.claimedDate && (
                    <span className="text-xs text-zinc-600 font-mono">
                      {claim.claimedDate}
                    </span>
                  )}
                  {claim.paidAuthorityFlag && (
                    <FlagBadge label="Paid Authority" tone="amber" />
                  )}
                  {claim.hasTimeMachineDiff && (
                    <FlagBadge label="Time Machine" tone="zinc" />
                  )}
                </div>

                <p className="text-sm text-zinc-200 leading-relaxed">
                  {claim.text}
                </p>

                <div className="flex items-center gap-3 text-xs text-zinc-500">
                  <span>
                    {claim.evidenceCount}{" "}
                    {claim.evidenceCount === 1 ? "receipt" : "receipts"} found
                  </span>
                  {claim.interviewQuestionCount > 0 && (
                    <span>
                      {claim.interviewQuestionCount} interview{" "}
                      {claim.interviewQuestionCount === 1
                        ? "question"
                        : "questions"}
                    </span>
                  )}
                </div>

                {/* Blurred locked receipt preview strip */}
                <div
                  className="relative rounded-md border border-zinc-800 bg-[#18181B] overflow-hidden h-14 select-none"
                  aria-label="Receipt preview locked"
                >
                  <div
                    className="absolute inset-0 flex items-center px-4 gap-4 opacity-20 pointer-events-none"
                    aria-hidden
                  >
                    <div className="h-2 bg-zinc-500 rounded w-28" />
                    <div className="h-2 bg-zinc-500 rounded w-16" />
                    <div className="h-2 bg-zinc-500 rounded w-36" />
                    <div className="h-2 bg-zinc-500 rounded w-20" />
                  </div>
                  <div className="absolute inset-0 backdrop-blur-sm bg-[#111113]/70 flex items-center justify-center">
                    <span className="text-xs text-zinc-500">
                      Source receipts locked
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Creem Checkout Unlock Card */}
      <div className="rounded-lg border-[1.5px] border-zinc-600 bg-[#111113] p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Unlock Full Receipts
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            Everything included with full access:
          </p>
        </div>
        <ul className="space-y-1.5 text-xs text-[#A1A1AA]">
          {[
            "Full source receipts with Tier 1–3 ratings",
            "Keenable Time Machine historical diffs",
            "BS-detector interview questions",
            "Paid PR and authority flag details",
            "Identity warning full breakdown",
            "Neutral skips audit trail",
            "Shareable PDF-ready report",
            "Copy-to-clipboard Markdown export",
          ].map((item) => (
            <li key={item} className="flex items-start gap-2">
              <span className="text-zinc-600 mt-px shrink-0">—</span>
              {item}
            </li>
          ))}
        </ul>
        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <a
            href={`/api/checkout?plan=unlock&reportId=${report.id}`}
            className="flex-1 text-center px-4 py-2.5 rounded-md bg-zinc-100 text-zinc-950 text-sm font-medium hover:bg-white transition-colors"
          >
            {BRAND.unlockProductName} — {BRAND.unlockPriceLabel}
          </a>
          <a
            href={`/api/checkout?plan=pro&reportId=${report.id}`}
            className="flex-1 text-center px-4 py-2.5 rounded-md bg-transparent text-zinc-300 text-sm font-medium border border-zinc-700 hover:border-zinc-500 hover:text-zinc-100 transition-colors"
          >
            {BRAND.proProductName} — {BRAND.proPriceLabel}
          </a>
        </div>
      </div>
    </div>
  );
}
