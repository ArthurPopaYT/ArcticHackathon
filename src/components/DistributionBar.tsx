interface Segment {
  label: string;
  value: number;
  className: string;
}

/** Proportional segmented bar for the verdict distribution above the metric strip. */
export default function DistributionBar({ segments }: { segments: Segment[] }) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  const description = segments.map((s) => `${s.label}: ${s.value}`).join(", ");

  return (
    <div className="space-y-1.5">
      <div
        role="img"
        aria-label={`Verdict distribution. ${description}`}
        className="h-2 w-full rounded-full overflow-hidden bg-zinc-900 flex"
      >
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <span
                key={s.label}
                className={`h-full ${s.className} border-r border-[#09090b] last:border-r-0`}
                style={{ width: `${(s.value / total) * 100}%` }}
                title={`${s.label}: ${s.value}`}
              />
            ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-mono text-zinc-500" aria-hidden="true">
        {segments.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1 tabular-nums">
            <span className={`h-1.5 w-1.5 rounded-full ${s.className}`} />
            {s.label} {s.value}
          </span>
        ))}
      </div>
    </div>
  );
}
