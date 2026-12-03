"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  compareDossiers,
  exportComparisonMarkdown,
  type ReviewPriority,
} from "@/lib/batch-compare";
import { getFallbackReport } from "@/lib/demo-fallback";

const DEMO_IDS = ["verified-builder", "private-corporate", "paid-pr-larp"] as const;

const PRIORITY_STYLE: Record<ReviewPriority, { label: string; className: string }> = {
  REVIEW_FIRST: {
    label: "Review first",
    className: "border-rose-800/60 bg-rose-950/30 text-rose-300",
  },
  CLARIFY: {
    label: "Clarify",
    className: "border-amber-800/60 bg-amber-950/30 text-amber-300",
  },
  CLEAR_TO_PROCEED: {
    label: "Clear to proceed",
    className: "border-emerald-800/60 bg-emerald-950/30 text-emerald-300",
  },
  INSUFFICIENT_DATA: {
    label: "Insufficient data",
    className: "border-zinc-700 bg-zinc-900 text-zinc-400",
  },
};

export default function CandidateCompareDemo() {
  const allReports = useMemo(
    () =>
      DEMO_IDS.map((id) => getFallbackReport(id)).filter(
        (r): r is NonNullable<typeof r> => r !== null
      ),
    []
  );

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    allReports.map((r) => r.id)
  );
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    []
  );

  const selectedReports = useMemo(
    () => allReports.filter((r) => selectedIds.includes(r.id)),
    [allReports, selectedIds]
  );

  const matrix = useMemo(() => compareDossiers(selectedReports), [selectedReports]);

  function toggle(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(exportComparisonMarkdown(selectedReports));
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="rounded-lg border border-zinc-800 bg-[#111113] p-4 sm:p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <fieldset className="space-y-2">
          <legend className="text-xs text-zinc-500 mb-2">
            Include candidates (cached demo dossiers)
          </legend>
          <div className="flex flex-wrap gap-2">
            {allReports.map((r) => {
              const inputId = `compare-${r.id}`;
              const checked = selectedIds.includes(r.id);
              return (
                <label
                  key={r.id}
                  htmlFor={inputId}
                  className={`inline-flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer transition-colors focus-within:ring-1 focus-within:ring-zinc-400 ${
                    checked
                      ? "border-zinc-500 bg-zinc-900 text-zinc-100"
                      : "border-zinc-800 text-zinc-500 hover:border-zinc-700"
                  }`}
                >
                  <input
                    id={inputId}
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(r.id)}
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                  {r.input.name || r.id}
                </label>
              );
            })}
          </div>
        </fieldset>
        <button
          type="button"
          onClick={handleCopy}
          disabled={selectedReports.length === 0}
          aria-live="polite"
          className="shrink-0 rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-500 hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
        >
          {copied ? "Copied" : "Copy Markdown Matrix"}
        </button>
      </div>

      {matrix.rows.length === 0 ? (
        <p className="rounded-md border border-dashed border-zinc-800 px-4 py-6 text-center text-xs text-zinc-500">
          Select at least one candidate to build the comparison matrix.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-md border border-zinc-800">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-[#09090b] text-zinc-500">
              <tr>
                {[
                  "Priority",
                  "Candidate",
                  "Verified",
                  "Private · Neutral",
                  "Contradicted",
                  "Paid PR / Flags",
                  "Next Step",
                ].map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800">
              {matrix.rows.map((row) => {
                const style = PRIORITY_STYLE[row.priority];
                const isStrongest = row.reportId === matrix.strongestEvidenceId;
                return (
                  <tr key={row.reportId} className="align-top text-zinc-300">
                    <td className="px-3 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] ${style.className}`}
                      >
                        {style.label}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-medium text-zinc-100">{row.name}</div>
                      {isStrongest && (
                        <span className="mt-1 inline-flex rounded border border-emerald-800/60 bg-emerald-950/30 px-1.5 py-0.5 text-[10px] text-emerald-300">
                          Strongest public evidence
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono whitespace-nowrap">
                      {row.verifiedCount}/{row.totalClaims}
                      <span className="text-zinc-500"> · {row.verifiedPct}%</span>
                    </td>
                    <td className="px-3 py-3 font-mono whitespace-nowrap">
                      {row.privateCount}
                      <span className="block text-[10px] text-zinc-500">0% penalty</span>
                    </td>
                    <td
                      className={`px-3 py-3 font-mono whitespace-nowrap ${
                        row.contradictedCount > 0 ? "text-rose-300" : ""
                      }`}
                    >
                      {row.contradictedCount}
                    </td>
                    <td
                      className="px-3 py-3 font-mono whitespace-nowrap"
                      title="Paid-PR-only claims / high-severity warnings + timeline mismatches"
                    >
                      <span className={row.paidAuthorityFlags > 0 ? "text-amber-300" : ""}>
                        {row.paidAuthorityFlags}
                      </span>
                      <span className="text-zinc-500">
                        {" "}
                        / {row.highSeverityWarnings + row.timelineMismatches}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-zinc-400 leading-relaxed max-w-xs">
                      {row.recommendedNextStep}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-zinc-500">{matrix.disclaimer}</p>
    </div>
  );
}
