"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { TeaserReport, ClaimCategory } from "@/types/dossier";
import { VerdictBadge, FlagBadge } from "@/components/EvidenceBadge";
import { BRAND } from "@/config/brand";
import EvidenceGraph from "@/components/EvidenceGraph";
import DistributionBar from "@/components/DistributionBar";

const categoryLabel: Record<ClaimCategory, string> = {
  WORK: "Work",
  STARTUP: "Startup",
  EDUCATION: "Education",
  OPEN_SOURCE: "Open Source",
  PRESS: "Press",
  AWARD: "Award",
  OTHER: "Other",
};

const tierPill =
  "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border tabular-nums";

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
    <div className="flex flex-col items-center gap-0.5 py-4 px-2 min-w-0 bg-[#111113]">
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
  const [linkCopied, setLinkCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  function handleCopyShareLink() {
    const url = `${window.location.origin}/report/${report.id}`;
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setLinkCopied(true);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setLinkCopied(false), 2000);
      })
      .catch(() => {
        // Clipboard unavailable (insecure context / denied) — fail silently.
      });
  }

  return (
    <div className="space-y-6 min-w-0">
      {report.cachedFallback === true && (
        <p
          role="status"
          className="rounded-md border border-amber-800/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-400"
        >
          CACHED DEMO SNAPSHOT — Live API temporarily unavailable (snapshot
          from {report.cachedAt ?? "earlier today"}).
        </p>
      )}

      {/* Header */}
      <div className="min-w-0">
        <h1 className="text-xl font-semibold text-zinc-100 break-words">
          {summary.headline}
        </h1>
        <p className="mt-1.5 text-sm text-[#A1A1AA] leading-relaxed">
          {summary.overallNote}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Link
            href={`/report/${report.id}`}
            className="inline-block text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            Shareable report link →
          </Link>
          <button
            type="button"
            onClick={handleCopyShareLink}
            className="no-print px-2.5 py-1 text-xs rounded-md bg-zinc-900 text-zinc-300 border border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            <span aria-live="polite">
              {linkCopied ? "Link copied" : "Copy Share Link"}
            </span>
          </button>
        </div>
      </div>

      <DistributionBar
        segments={[
          { label: "Verified", value: summary.verifiedCount, className: "bg-emerald-500" },
          { label: "Private · Neutral", value: summary.privateUnverifiableCount, className: "bg-zinc-500" },
          { label: "Contradicted", value: summary.contradictedCount, className: "bg-rose-500" },
          { label: "Flags", value: paidOrTimelineFlags, className: "bg-amber-500" },
        ]}
      />

      {/* 4-column metric strip — gap-px over zinc-800 yields uniform 1px hairlines */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-zinc-800 rounded-lg overflow-hidden border border-zinc-800">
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

      <EvidenceGraph
        mode="teaser"
        report={report}
        onUnlockClick={() =>
          document
            .getElementById("creem-unlock-card")
            ?.scrollIntoView({ behavior: "smooth" })
        }
      />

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
                    {categoryLabel[claim.category] ?? categoryLabel.OTHER}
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

                <p className="text-sm text-zinc-200 leading-relaxed break-words">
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

                {/* Source tier counts — aggregated only; URLs & snippets stay gated */}
                {(claim.tierCounts || claim.evidenceCount > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {claim.tierCounts && claim.tierCounts.tier1 > 0 && (
                      <span className={`${tierPill} bg-emerald-950/50 text-emerald-400 border-emerald-800/50`}>
                        {claim.tierCounts.tier1} Tier 1
                      </span>
                    )}
                    {claim.tierCounts && claim.tierCounts.tier2 > 0 && (
                      <span className={`${tierPill} bg-amber-950/50 text-amber-400 border-amber-800/50`}>
                        {claim.tierCounts.tier2} Tier 2
                      </span>
                    )}
                    {claim.tierCounts && claim.tierCounts.tier3 > 0 && (
                      <span className={`${tierPill} bg-rose-950/50 text-rose-400 border-rose-800/50`}>
                        {claim.tierCounts.tier3} Tier 3
                      </span>
                    )}
                    {claim.evidenceCount > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          document
                            .getElementById("creem-unlock-card")
                            ?.scrollIntoView({ behavior: "smooth" })
                        }
                        className="text-[11px] text-zinc-500 hover:text-zinc-300 underline underline-offset-2 transition-colors rounded-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
                      >
                        See URLs and snippets in the full dossier ({BRAND.unlockPriceLabel})
                      </button>
                    )}
                  </div>
                )}

                {/* Gated receipt footer */}
                <div className="border-t border-zinc-800/70 pt-2.5 flex items-center justify-between text-xs text-zinc-500">
                  <span>
                    {claim.evidenceCount} source receipt
                    {claim.evidenceCount === 1 ? "" : "s"} &amp; interview
                    probes gated
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Creem Checkout Unlock Card */}
      <div
        id="creem-unlock-card"
        className="scroll-mt-20 rounded-lg border-[1.5px] border-zinc-600 bg-[#111113] p-5 space-y-4"
      >
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">
            Get the full dossier
          </h2>
          <p className="mt-1 text-xs text-zinc-500">
            What the full dossier adds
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
            className="flex-1 text-center px-4 py-2.5 rounded-md bg-zinc-100 text-zinc-950 text-sm font-medium hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[#111113]"
          >
            {BRAND.unlockProductName} — {BRAND.unlockPriceLabel}
          </a>
          <a
            href={`/api/checkout?plan=pro&reportId=${report.id}`}
            className="flex-1 text-center px-4 py-2.5 rounded-md bg-transparent text-zinc-300 text-sm font-medium border border-zinc-700 hover:border-zinc-500 hover:text-zinc-100 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
          >
            {BRAND.proProductName} — {BRAND.proPriceLabel}
          </a>
        </div>
      </div>
    </div>
  );
}
