"use client";

import { useMemo, useState } from "react";
import type { IdentityWarning, ScanReport, VerdictBucket } from "@/types/dossier";
import { buildCareerTimelineData } from "@/lib/recruiter-workflows";
import { VerdictBadge } from "@/components/EvidenceBadge";

/**
 * Timeline-engine findings (71-tech release registry, pre-founding roles,
 * overlapping C-suite roles) surface as ACCOUNT_AGE_MISMATCH warnings with
 * these titles — see src/lib/timeline-engine.ts and verifier.ts.
 */
const TIMELINE_TITLE_RE =
  /impossible|before it existed|before the first|C-suite roles at once|in a claim dated|registered after the claimed/i;

function isTimelineWarning(w: IdentityWarning): boolean {
  return w.type === "ACCOUNT_AGE_MISMATCH" && TIMELINE_TITLE_RE.test(w.title);
}

const BAR_MAX_PX = 96;

export default function InteractiveTimeline({ report }: { report: ScanReport }) {
  const timeline = useMemo(() => buildCareerTimelineData(report), [report]);
  const timelineWarnings = report.identityWarnings.filter(isTimelineWarning);
  const tmMismatches = report.claims.filter((c) => c.timeMachineDiff?.mismatch);
  const hasDiffs = report.claims.some((c) => c.timeMachineDiff);

  const defaultYear = useMemo(() => {
    const withContra = timeline.years.find((y) => y.contradicted.length > 0);
    if (withContra) return withContra.year;
    const populated = [...timeline.years].reverse().find((y) => y.claimed.length > 0);
    return populated?.year ?? timeline.years[timeline.years.length - 1]?.year ?? null;
  }, [timeline]);

  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const activeYear = pickedYear ?? defaultYear;

  if (timeline.years.length === 0 && timelineWarnings.length === 0 && !hasDiffs) {
    return null;
  }

  const bucketById = new Map<string, VerdictBucket>(report.claims.map((c) => [c.id, c.bucket]));
  const maxCount = Math.max(1, ...timeline.years.map((y) => y.claimed.length));
  const contradictedDated = new Set(
    timeline.years.flatMap((y) => y.contradicted.map((r) => r.claimId))
  ).size;
  const activeRow = timeline.years.find((y) => y.year === activeYear) ?? null;
  const showAnomalies = timelineWarnings.length > 0 || tmMismatches.length > 0;

  return (
    <section className="rounded-lg border border-zinc-800 bg-[#111113] p-5 space-y-4 min-w-0">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-zinc-200">
            Chronological Proof-of-Work &amp; Anachronism Audit
          </h2>
          <p className="mt-0.5 font-mono text-[11px] text-zinc-500 tabular-nums">
            {timeline.range ? `${timeline.range.from}–${timeline.range.to}` : "No dated claims"} ·{" "}
            {timeline.totals.dated} dated claim{timeline.totals.dated === 1 ? "" : "s"} ·{" "}
            <span className={contradictedDated > 0 ? "text-rose-400" : undefined}>
              {contradictedDated} contradicted
            </span>
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded border border-zinc-700/60 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-400" aria-hidden="true" />
          71-Tech Release Registry
        </span>
      </div>

      {/* Anomaly callouts */}
      {showAnomalies && (
        <ul className="space-y-1.5">
          {timelineWarnings.map((w, i) => (
            <li
              key={`tw-${i}`}
              className="rounded-md border border-rose-800/40 bg-rose-950/20 px-3 py-2"
            >
              <p className="text-xs font-medium text-rose-300">{w.title}</p>
              <p className="mt-0.5 text-[11px] text-zinc-400 leading-relaxed">{w.detail}</p>
            </li>
          ))}
          {tmMismatches.map((c) => (
            <li
              key={`tm-${c.id}`}
              className="rounded-md border border-amber-800/40 bg-amber-950/20 px-3 py-2"
            >
              <p className="text-xs font-medium text-amber-300">
                Historical index mismatch: {c.timeMachineDiff?.target}
              </p>
              <p className="mt-0.5 text-[11px] text-zinc-400 leading-relaxed">
                Claimed {c.timeMachineDiff?.claimedDate}, checked as of{" "}
                {c.timeMachineDiff?.checkedAsOf}. {c.timeMachineDiff?.summary}
              </p>
            </li>
          ))}
        </ul>
      )}

      {/* Year columns */}
      {timeline.years.length > 0 && (
        <>
          <div className="overflow-x-auto overflow-y-hidden -mx-1 px-1 pb-1">
            <div className="flex items-end gap-1.5 min-w-max" role="group" aria-label="Claims per year">
              {timeline.years.map((y) => {
                const total = y.claimed.length;
                const h = (n: number) => (total === 0 ? 0 : (n / maxCount) * BAR_MAX_PX);
                const isActive = y.year === activeYear;
                return (
                  <button
                    key={y.year}
                    type="button"
                    aria-pressed={isActive}
                    aria-label={`${y.year}: ${total} claims, ${y.verified.length} verified, ${y.privateUnverifiable.length} private, ${y.contradicted.length} contradicted`}
                    onClick={() => setPickedYear(y.year)}
                    className={`group flex w-11 shrink-0 flex-col items-center gap-1.5 rounded-md border px-1 pt-2 pb-1.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400 ${
                      isActive
                        ? "border-zinc-500 bg-zinc-800/70"
                        : "border-transparent hover:border-zinc-700 hover:bg-zinc-900"
                    }`}
                  >
                    <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                      {total || ""}
                    </span>
                    <span
                      className="flex w-4 flex-col-reverse overflow-hidden rounded-sm bg-zinc-900"
                      style={{ height: BAR_MAX_PX }}
                    >
                      <span className="block bg-emerald-500/80" style={{ height: h(y.verified.length) }} />
                      <span className="block bg-zinc-500/80" style={{ height: h(y.privateUnverifiable.length) }} />
                      <span className="block bg-rose-500/80" style={{ height: h(y.contradicted.length) }} />
                    </span>
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        isActive ? "text-zinc-100" : "text-zinc-500 group-hover:text-zinc-300"
                      }`}
                    >
                      &apos;{String(y.year).slice(2)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono text-zinc-500">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
              Verified
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" aria-hidden="true" />
              Private · Neutral
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" aria-hidden="true" />
              Contradicted
            </span>
          </div>

          {/* Active year detail */}
          {activeRow && (
            <div className="rounded-md border border-zinc-800 bg-[#0c0c0e] p-3 space-y-2" aria-live="polite">
              <p className="font-mono text-xs text-zinc-300">
                {activeRow.year} · {activeRow.claimed.length} claim
                {activeRow.claimed.length === 1 ? "" : "s"} active
              </p>
              {activeRow.claimed.length > 0 ? (
                <ul className="space-y-2">
                  {activeRow.claimed.map((ref) => {
                    const bucket = bucketById.get(ref.claimId);
                    return (
                      <li key={ref.claimId} className="flex flex-wrap items-start gap-2 min-w-0">
                        {bucket && <VerdictBadge bucket={bucket} />}
                        <span className="text-xs text-zinc-300 leading-relaxed break-words min-w-0 flex-1">
                          {ref.text}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-zinc-600">No claims dated to this year.</p>
              )}
            </div>
          )}
        </>
      )}

      {timeline.undated.length > 0 && (
        <p className="text-[11px] text-zinc-600">
          {timeline.undated.length} undated claim{timeline.undated.length === 1 ? "" : "s"} not
          plotted — still listed in the receipts below.
        </p>
      )}
    </section>
  );
}
