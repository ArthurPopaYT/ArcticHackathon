// Live cost & latency telemetry for one scan.
//
// Prices (checked 2026-12-03):
// - Keenable: $4 per 1,000 for search (pro), fetch, Time Machine search (docs.keenable.ai/pricing).
//   The first 100,000 requests a month are free; this module prices them at list rate
//   so the number shown is the true marginal cost after the free tier.
// - Claude: Anthropic list prices per 1M tokens (input / output). The model is read
//   from CLAUDE_MODEL like src/lib/claude.ts does.
// - Creem: platform fee 3.9% + $0.40 per transaction (docs.creem.io).

export const KEENABLE_PRICE_PER_CALL_USD = 0.004;
export const CREEM_FEE_PERCENT = 0.039;
export const CREEM_FEE_FIXED_USD = 0.4;
export const UNLOCK_PRICE_USD = 4.99;

/** USD per 1M tokens. */
export const CLAUDE_PRICES: Record<string, { input: number; output: number }> = {
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-haiku-4-5": { input: 1, output: 5 },
  "claude-opus-5-5": { input: 4, output: 20 },
};

const DEFAULT_MODEL = "claude-sonnet-4-6";

export interface ScanTelemetryParams {
  keenableSearches: number;
  keenableFetches: number;
  timeMachineQueries: number;
  claudeInputTokens: number;
  claudeOutputTokens: number;
  durationMs: number;
  sourcesChecked: number;
  /** Defaults to process.env.CLAUDE_MODEL, then claude-sonnet-4-6. */
  claudeModel?: string;
  /** Tokens per model actually used. When given, each model is priced at its own rate. */
  claudeUsageByModel?: Record<string, { inputTokens: number; outputTokens: number }>;
  /** Defaults to $4.99 (the Creem one-time unlock). */
  priceUsd?: number;
}

export interface ScanTelemetry {
  keenableCostUsd: number;
  claudeCostUsd: number;
  estimatedCostUsd: number;
  creemFeeUsd: number;
  priceUsd: number;
  netRevenueUsd: number;
  grossMarginPercent: number;
  durationSeconds: number;
  sourcesChecked: number;
  claudeModel: string;
  summary: string;
}

function nonNegative(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function round(n: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

export function computeScanTelemetry(params: ScanTelemetryParams): ScanTelemetry {
  const envModel = typeof process !== "undefined" ? process.env.CLAUDE_MODEL : undefined;
  const claudeModel = params.claudeModel ?? envModel ?? DEFAULT_MODEL;
  // API responses name dated snapshots ("claude-haiku-4-5-20251001"): price them as the base id.
  const priceOf = (model: string) =>
    CLAUDE_PRICES[model] ?? CLAUDE_PRICES[model.replace(/-\d{8}$/, "")] ?? CLAUDE_PRICES[DEFAULT_MODEL];
  const prices = priceOf(claudeModel);
  const perModel = Object.entries(params.claudeUsageByModel ?? {});

  const keenableCalls =
    nonNegative(params.keenableSearches) + nonNegative(params.keenableFetches) + nonNegative(params.timeMachineQueries);
  const keenableCostUsd = keenableCalls * KEENABLE_PRICE_PER_CALL_USD;
  const claudeCostUsd =
    perModel.length > 0
      ? perModel.reduce((sum, [model, u]) => {
          const p = priceOf(model);
          return sum + (nonNegative(u.inputTokens) / 1_000_000) * p.input + (nonNegative(u.outputTokens) / 1_000_000) * p.output;
        }, 0)
      : (nonNegative(params.claudeInputTokens) / 1_000_000) * prices.input +
        (nonNegative(params.claudeOutputTokens) / 1_000_000) * prices.output;
  const estimatedCostUsd = keenableCostUsd + claudeCostUsd;

  const priceUsd = params.priceUsd ?? UNLOCK_PRICE_USD;
  const creemFeeUsd = priceUsd * CREEM_FEE_PERCENT + CREEM_FEE_FIXED_USD;
  const netRevenueUsd = priceUsd - creemFeeUsd;
  const grossMarginPercent = priceUsd > 0 ? ((netRevenueUsd - estimatedCostUsd) / priceUsd) * 100 : 0;

  const durationSeconds = nonNegative(params.durationMs) / 1000;
  const sources = Math.round(nonNegative(params.sourcesChecked));

  const cost = estimatedCostUsd < 0.01 ? `$${estimatedCostUsd.toFixed(3)}` : `$${estimatedCostUsd.toFixed(2)}`;
  const summary = `${cost} COGS · ${Math.round(grossMarginPercent)}% margin · ${sources} sources · ${durationSeconds.toFixed(1)}s`;

  return {
    keenableCostUsd: round(keenableCostUsd, 4),
    claudeCostUsd: round(claudeCostUsd, 4),
    estimatedCostUsd: round(estimatedCostUsd, 4),
    creemFeeUsd: round(creemFeeUsd, 4),
    priceUsd,
    netRevenueUsd: round(netRevenueUsd, 4),
    grossMarginPercent: round(grossMarginPercent, 1),
    durationSeconds: round(durationSeconds, 2),
    sourcesChecked: sources,
    claudeModel: perModel.length > 0 ? perModel.map(([m]) => m).join(" + ") : claudeModel,
    summary,
  };
}
