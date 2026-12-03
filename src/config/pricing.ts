// Single source for prices and unit-economics assumptions. Pure (no fs), so client
// pages such as /companies can compute the margins they show instead of hard-coding them.

export const PRICING = {
  ONE_TIME_UNLOCK_CENTS: 499,
  PRO_MONTHLY_CENTS: 2900,
  PRO_CREDITS_PER_PERIOD: 15,
  /** Creem: 3.9% + $0.40 per successful transaction. */
  CREEM_FEE_BPS: 390,
  CREEM_FEE_FIXED_CENTS: 40,
  /** Keenable search/fetch + Claude per full scan, measured live (reference scan $0.191, docs/FINAL_PITCH_DECK.md). */
  COGS_PER_SCAN_CENTS: 19,
} as const;

/** Creem fee for one transaction, in cents. */
export function creemFeeCents(priceCents: number): number {
  return priceCents > 0 ? Math.round((priceCents * PRICING.CREEM_FEE_BPS) / 10_000) + PRICING.CREEM_FEE_FIXED_CENTS : 0;
}

/** Gross margin % (1 decimal) for a price that covers `scans` dossiers at worst-case full usage. */
export function grossMarginPct(priceCents: number, scans: number): number {
  if (priceCents <= 0) return 0;
  const gross = priceCents - creemFeeCents(priceCents) - scans * PRICING.COGS_PER_SCAN_CENTS;
  return Math.round((gross / priceCents) * 1000) / 10;
}

/** "$0.25" */
export const COGS_PER_SCAN_LABEL = `$${(PRICING.COGS_PER_SCAN_CENTS / 100).toFixed(2)}`;
