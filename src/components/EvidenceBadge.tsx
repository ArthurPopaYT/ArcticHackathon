import type { VerdictBucket, SourceTier } from "@/types/dossier";

const badgeBase =
  "inline-flex items-center px-2 py-0.5 rounded text-xs font-medium";

const verdictConfig: Record<
  VerdictBucket,
  { label: string; className: string }
> = {
  VERIFIED: {
    label: "Verified",
    className:
      "bg-emerald-950/60 text-emerald-400 border border-emerald-800/50",
  },
  PRIVATE_UNVERIFIABLE: {
    label: "Private / Unverifiable (Neutral)",
    className: "bg-zinc-800/60 text-zinc-400 border border-zinc-700/50",
  },
  CONTRADICTED: {
    label: "Contradicted",
    className: "bg-rose-950/60 text-rose-400 border border-rose-800/50",
  },
};

const tierConfig: Record<SourceTier, { label: string; className: string }> = {
  TIER_1_INDEPENDENT: {
    label: "Tier 1 · Independent",
    className:
      "bg-emerald-950/60 text-emerald-400 border border-emerald-800/50",
  },
  TIER_2_SELF_OR_PAID: {
    label: "Tier 2 · Self / Paid Authority",
    className: "bg-amber-950/60 text-amber-400 border border-amber-800/50",
  },
  TIER_3_CONTRADICTED: {
    label: "Tier 3 · Contradicted",
    className: "bg-rose-950/60 text-rose-400 border border-rose-800/50",
  },
};

const toneClass: Record<"amber" | "rose" | "zinc", string> = {
  amber: "bg-amber-950/60 text-amber-400 border border-amber-800/50",
  rose: "bg-rose-950/60 text-rose-400 border border-rose-800/50",
  zinc: "bg-zinc-800/60 text-zinc-400 border border-zinc-700/50",
};

export function VerdictBadge({ bucket }: { bucket: VerdictBucket }) {
  const { label, className } = verdictConfig[bucket];
  return <span className={`${badgeBase} ${className}`}>{label}</span>;
}

export function SourceTierBadge({ tier }: { tier: SourceTier }) {
  const { label, className } = tierConfig[tier];
  return <span className={`${badgeBase} ${className}`}>{label}</span>;
}

export function FlagBadge({
  label,
  tone = "zinc",
}: {
  label: string;
  tone?: "amber" | "rose" | "zinc";
}) {
  return (
    <span className={`${badgeBase} ${toneClass[tone]}`}>{label}</span>
  );
}
