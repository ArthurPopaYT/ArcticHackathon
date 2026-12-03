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
      {/* No legend: the metric strip right below already labels every count. */}
    </div>
  );
}
