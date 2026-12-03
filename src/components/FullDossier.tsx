"use client";

import { useState } from "react";
import type { ScanReport, ClaimCategory } from "@/types/dossier";
import {
  VerdictBadge,
  SourceTierBadge,
  FlagBadge,
} from "@/components/EvidenceBadge";

const categoryLabel: Record<ClaimCategory, string> = {
  WORK: "Work",
  STARTUP: "Startup",
  EDUCATION: "Education",
  OPEN_SOURCE: "Open Source",
  PRESS: "Press",
  AWARD: "Award",
  OTHER: "Other",
};

const targetTypeLabel: Record<string, string> = {
  TECHNICAL_PROBE: "Technical Probe",
  REFERENCE_CHECK: "Reference Check",
  CONTRADICTION_PROBE: "Contradiction Probe",
};

function buildMarkdown(report: ScanReport): string {
  const { summary, claims, skippedSources, identityWarnings } = report;
  const lines: string[] = [];

  lines.push(`# ${summary.headline}`);
  lines.push(`\n${summary.overallNote}\n`);
  lines.push(`## Summary`);
  lines.push(`- Verified: ${summary.verifiedCount}`);
  lines.push(`- Private / Unverifiable: ${summary.privateUnverifiableCount}`);
  lines.push(`- Contradicted: ${summary.contradictedCount}`);
  lines.push(
    `- Paid PR / Timeline Flags: ${summary.paidAuthorityCount + summary.timelineMismatchCount}`
  );

  if (identityWarnings.length > 0) {
    lines.push(`\n## Identity & Paid Authority Warnings`);
    for (const w of identityWarnings) {
      lines.push(`\n### [${w.severity}] ${w.title}`);
      lines.push(`*Type: ${w.type}*`);
      lines.push(`\n${w.detail}`);
    }
  }

  lines.push(`\n## Claims`);
  for (const claim of claims) {
    lines.push(`\n### ${claim.text}`);
    lines.push(
      `**Verdict:** ${claim.bucket} | **Category:** ${claim.category}${
        claim.claimedDate ? ` | **Date:** ${claim.claimedDate}` : ""
      }`
    );
    lines.push(`\n${claim.summary}`);

    if (claim.timeMachineDiff) {
      const d = claim.timeMachineDiff;
      lines.push(`\n**Time Machine Diff**`);
      lines.push(`- Target: ${d.target}`);
      lines.push(`- Claimed: ${d.claimedDate}`);
      lines.push(`- Checked As Of: ${d.checkedAsOf}`);
      lines.push(`- Found in Index: ${d.foundInIndex ? "Yes" : "No"}`);
      lines.push(`- ${d.mismatch ? "Mismatch" : "Match"}: ${d.summary}`);
      if (d.sourceUrl) lines.push(`- Source: ${d.sourceUrl}`);
    }

    if (claim.evidence.length > 0) {
      lines.push(`\n**Source Receipts**`);
      for (const ev of claim.evidence) {
        lines.push(
          `- [${ev.title}](${ev.url}) — ${ev.tier}: ${ev.snippet}`
        );
        if (ev.paidPrFlags.length > 0) {
          lines.push(`  - Paid PR flags: ${ev.paidPrFlags.join(", ")}`);
        }
      }
    }

    if (claim.interviewQuestions.length > 0) {
      lines.push(`\n**Interview Questions**`);
      for (const q of claim.interviewQuestions) {
        lines.push(`- **[${q.targetType}]** ${q.question}`);
        lines.push(`  - What to listen for: ${q.whatToListenFor}`);
      }
    }
  }

  if (skippedSources.length > 0) {
    lines.push(`\n## Neutral Skips Audit Trail`);
    lines.push(`*All skips below are neutral — zero penalty applied.*`);
    for (const s of skippedSources) {
      lines.push(`\n- **${s.reason}** — [${s.title}](${s.url})`);
      lines.push(`  ${s.detail}`);
    }
  }

  return lines.join("\n");
}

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

export default function FullDossier({ report }: { report: ScanReport }) {
  const [copied, setCopied] = useState(false);
  const { summary, claims, skippedSources, identityWarnings } = report;
  const paidOrTimelineFlags =
    summary.paidAuthorityCount + summary.timelineMismatchCount;

  function handleCopyMarkdown() {
    const md = buildMarkdown(report);
    navigator.clipboard.writeText(md).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="space-y-8">
      {/* Top bar */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-xl font-semibold text-zinc-100">
            {summary.headline}
          </h1>
          <div className="flex items-center gap-2 no-print">
            {report.unlockPlan && (
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-zinc-800 text-zinc-400 border border-zinc-700">
                {report.unlockPlan === "PRO" ? "Pro" : "One-Time Unlock"}
              </span>
            )}
            <button
              onClick={handleCopyMarkdown}
              className="px-3 py-1.5 text-xs rounded-md bg-zinc-900 text-zinc-300 border border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
            >
              {copied ? "Copied" : "Copy Markdown"}
            </button>
            <button
              onClick={() => window.print()}
              className="px-3 py-1.5 text-xs rounded-md bg-zinc-900 text-zinc-300 border border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
            >
              Print / Save PDF
            </button>
          </div>
        </div>
        <p className="text-sm text-[#A1A1AA] leading-relaxed">
          {summary.overallNote}
        </p>
      </div>

      {/* Metric strip */}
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

      {/* Identity & Paid Authority Warnings */}
      {(identityWarnings.length > 0 || report.paidAuthorityDetected) && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-zinc-300">
            Identity &amp; Paid Authority Warnings
          </h2>
          {report.paidAuthorityDetected && identityWarnings.length === 0 && (
            <div className="rounded-lg border border-amber-800/40 bg-amber-950/20 p-4">
              <p className="text-xs text-amber-400">
                Paid authority sources detected. See individual claim receipts
                for details.
              </p>
            </div>
          )}
          {identityWarnings.map((warning, i) => (
            <div
              key={i}
              className={`rounded-lg border p-4 space-y-1.5 ${
                warning.severity === "HIGH"
                  ? "border-rose-800/40 bg-rose-950/20"
                  : "border-amber-800/40 bg-amber-950/20"
              }`}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                    warning.severity === "HIGH"
                      ? "bg-rose-950/60 text-rose-400 border border-rose-800/50"
                      : "bg-amber-950/60 text-amber-400 border border-amber-800/50"
                  }`}
                >
                  {warning.severity}
                </span>
                <span className="text-xs text-zinc-500 font-mono">
                  {warning.type.replace(/_/g, " ")}
                </span>
              </div>
              <p className="text-sm font-medium text-zinc-200">
                {warning.title}
              </p>
              <p className="text-xs text-[#A1A1AA] leading-relaxed">
                {warning.detail}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Claim-by-Claim Receipts */}
      {claims.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-sm font-medium text-zinc-300">
            Claim-by-Claim Receipts
          </h2>
          {claims.map((claim) => (
            <div
              key={claim.id}
              className="rounded-lg border border-zinc-800 bg-[#111113] divide-y divide-zinc-800"
            >
              {/* Claim header */}
              <div className="p-4 space-y-2">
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
                </div>
                <p className="text-sm text-zinc-100 leading-relaxed">
                  {claim.text}
                </p>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  {claim.summary}
                </p>
              </div>

              {/* Time Machine Diff */}
              {claim.timeMachineDiff && (
                <div className="p-4 bg-[#18181B] space-y-3">
                  <p className="text-xs font-medium text-zinc-400">
                    Time Machine Diff
                  </p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    {[
                      ["Target", claim.timeMachineDiff.target],
                      ["Claimed", claim.timeMachineDiff.claimedDate],
                      ["Checked As Of", claim.timeMachineDiff.checkedAsOf],
                    ].map(([dt, dd]) => (
                      <div key={dt}>
                        <dt className="text-zinc-600">{dt}</dt>
                        <dd className="text-zinc-300 font-mono">{dd}</dd>
                      </div>
                    ))}
                    <div>
                      <dt className="text-zinc-600">Found in Index</dt>
                      <dd
                        className={
                          claim.timeMachineDiff.foundInIndex
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }
                      >
                        {claim.timeMachineDiff.foundInIndex ? "Yes" : "No"}
                      </dd>
                    </div>
                  </dl>
                  <p
                    className={`text-xs leading-relaxed ${
                      claim.timeMachineDiff.mismatch
                        ? "text-rose-400"
                        : "text-zinc-400"
                    }`}
                  >
                    {claim.timeMachineDiff.mismatch ? "Mismatch: " : "Match: "}
                    {claim.timeMachineDiff.summary}
                  </p>
                  {claim.timeMachineDiff.sourceUrl && (
                    <a
                      href={claim.timeMachineDiff.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 transition-colors break-all"
                    >
                      {claim.timeMachineDiff.sourceUrl}
                    </a>
                  )}
                </div>
              )}

              {/* Source Receipts */}
              {claim.evidence.length > 0 && (
                <div className="p-4 space-y-3">
                  <p className="text-xs font-medium text-zinc-400">
                    Source Receipts
                  </p>
                  <div className="space-y-3">
                    {claim.evidence.map((ev, i) => (
                      <div
                        key={i}
                        className="rounded-md border border-zinc-800 bg-[#18181B] p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <SourceTierBadge tier={ev.tier} />
                          {ev.capturedAt && (
                            <span className="text-[10px] text-zinc-600 font-mono">
                              {ev.capturedAt}
                            </span>
                          )}
                        </div>
                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block text-xs text-zinc-300 hover:text-zinc-100 underline underline-offset-2 transition-colors truncate"
                        >
                          {ev.title}
                        </a>
                        <p className="text-xs text-zinc-500 leading-relaxed">
                          {ev.snippet}
                        </p>
                        <p className="text-xs text-zinc-600 italic">
                          {ev.tierReason}
                        </p>
                        {ev.signalsMatched.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {ev.signalsMatched.map((s, j) => (
                              <FlagBadge key={j} label={s} tone="zinc" />
                            ))}
                          </div>
                        )}
                        {ev.paidPrFlags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {ev.paidPrFlags.map((f, j) => (
                              <FlagBadge key={j} label={f} tone="amber" />
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* BS-Detector Interview Questions */}
              {claim.interviewQuestions.length > 0 && (
                <div className="p-4 space-y-3">
                  <p className="text-xs font-medium text-zinc-400">
                    BS-Detector Interview Questions
                  </p>
                  <div className="space-y-4">
                    {claim.interviewQuestions.map((q, i) => (
                      <div key={i} className="space-y-1.5">
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium bg-zinc-800/60 text-zinc-500 border border-zinc-700/50">
                          {targetTypeLabel[q.targetType] ?? q.targetType}
                        </span>
                        <p className="text-sm text-zinc-200">{q.question}</p>
                        <p className="text-xs text-[#A1A1AA]">
                          <span className="text-zinc-600">
                            What to listen for:{" "}
                          </span>
                          {q.whatToListenFor}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Neutral Skips Audit Trail */}
      {skippedSources.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-medium text-zinc-300">
            Neutral Skips Audit Trail
          </h2>
          <p className="text-xs text-zinc-500">
            Sources below were skipped — neutral, zero penalty applied.
          </p>
          <div className="space-y-2">
            {skippedSources.map((s, i) => (
              <div
                key={i}
                className="rounded-md border border-zinc-800 bg-[#111113] p-3 space-y-1.5"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <FlagBadge
                    label={
                      s.reason === "LOGIN_GATED"
                        ? "Login-Gated"
                        : "Ambiguous Namesake"
                    }
                    tone="zinc"
                  />
                  <span className="text-[10px] text-zinc-600 italic">
                    Neutral — zero penalty applied
                  </span>
                </div>
                <a
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-2 transition-colors"
                >
                  {s.title}
                </a>
                <p className="text-xs text-zinc-600 leading-relaxed">
                  {s.detail}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
