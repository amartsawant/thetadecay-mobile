// Backtests: submit a run, list runs with the month's quota, and read one run's results.
// Shared by the API (validates) and the web app (types). Money in integer paise, dates as IST
// trading dates. Results are descriptive only: what happened in the period, and the method.
import { z } from 'zod';

const paise = z.number().int();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const backtestRequestSchema = z.object({
  definitionId: z.string().min(1).max(200),
  index: z.string().regex(/^[A-Z0-9]{2,20}$/),
  from: isoDate,
  to: isoDate,
  capitalPaise: z.number().int().positive().max(1_000_000_000_000),
  maxLossPaise: z.number().int().positive().max(1_000_000_000_000),
  /** Trade this many times the strategy's lots (1 when absent). */
  lots: z.number().int().min(1).max(100).optional(),
  /** Run with and without adjustments (true), or with adjustments only. */
  compare: z.boolean().default(true),
});
export type BacktestRequest = z.infer<typeof backtestRequestSchema>;

export const backtestStatusSchema = z.enum(['queued', 'running', 'done', 'failed']);
export type BacktestStatus = z.infer<typeof backtestStatusSchema>;

export const backtestSummarySchema = z.object({
  firstDate: isoDate.nullable(),
  lastDate: isoDate.nullable(),
  tradingDays: z.number().int(),
  startingCapitalPaise: paise,
  endingEquityPaise: paise,
  netPaise: paise,
  chargesPaise: paise,
  trades: z.number().int(),
  winningTrades: z.number().int(),
  winRateBps: z.number().int(),
  averageTradePaise: paise,
  bestTradePaise: paise.nullable(),
  worstTradePaise: paise.nullable(),
  maxDrawdownPaise: paise,
  maxDrawdownBps: z.number().int(),
  adjustedTrades: z.number().int(),
  adjustments: z.number().int(),
  estimatedPrices: z.number().int(),
  daysWithMissingPrices: z.number().int(),
  refusedForCapital: z.number().int(),
});
export type BacktestSummaryView = z.infer<typeof backtestSummarySchema>;

export const backtestTradeSchema = z.object({
  cycle: z.number().int(),
  entryDate: isoDate,
  exitDate: isoDate.nullable(),
  exitReason: z.string(),
  realisedPaise: paise,
  chargesPaise: paise,
  netPaise: paise,
  adjustments: z.number().int(),
  estimatedPrices: z.boolean(),
});
export type BacktestTradeView = z.infer<typeof backtestTradeSchema>;

/** How the result was made: every label the build reference asks a result to carry. */
export const backtestLabelsSchema = z.object({
  /** "End-of-day backtest" or "Intraday backtest". */
  quality: z.string(),
  /** True when any price used was a settlement price instead of a traded close. */
  estimatedPrices: z.boolean(),
  /** True while the strategy's values are placeholders the owner has not approved. */
  valuesNotApproved: z.boolean(),
  sources: z.array(z.string()),
  firstDate: isoDate.nullable(),
  lastDate: isoDate.nullable(),
  /** A hash of the exact data used, so a result can be traced to its inputs. */
  dataVersion: z.string(),
  /** Plain-language method notes (when rules are checked, how fills and charges are priced). */
  method: z.array(z.string()),
  /** The paper figures used: model versions, and "+custom" when any figure was the user's own. */
  paperModel: z.string(),
});
export type BacktestLabels = z.infer<typeof backtestLabelsSchema>;

export const backtestRunSchema = z.object({
  variant: z.enum(['with', 'without']),
  summary: backtestSummarySchema,
  trades: z.array(backtestTradeSchema),
  curve: z.array(z.object({ date: isoDate, equityPaise: paise })),
  labels: backtestLabelsSchema,
});
export type BacktestRun = z.infer<typeof backtestRunSchema>;

export const backtestJobSchema = z.object({
  id: z.string(),
  definitionId: z.string(),
  strategyName: z.string(),
  index: z.string(),
  from: isoDate,
  to: isoDate,
  capitalPaise: paise,
  maxLossPaise: paise,
  lots: z.number().int(),
  compare: z.boolean(),
  status: backtestStatusSchema,
  error: z.string().nullable(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  /** Net P&L of each finished run, for lists. */
  netWithPaise: paise.nullable(),
  netWithoutPaise: paise.nullable(),
});
export type BacktestJob = z.infer<typeof backtestJobSchema>;

export const backtestQuotaSchema = z.object({
  month: z.string(),
  used: z.number().int(),
  /** Null: no monthly limit on this plan. */
  limit: z.number().int().nullable(),
});

export const backtestListResponseSchema = z.object({
  jobs: z.array(backtestJobSchema),
  quota: backtestQuotaSchema,
});
export type BacktestListResponse = z.infer<typeof backtestListResponseSchema>;

export const backtestDetailResponseSchema = z.object({
  job: backtestJobSchema,
  runs: z.array(backtestRunSchema),
});
export type BacktestDetailResponse = z.infer<typeof backtestDetailResponseSchema>;

export const backtestCreatedSchema = z.object({
  id: z.string(),
  status: backtestStatusSchema,
  /** True when an identical earlier run answered it; no run was used. */
  cached: z.boolean(),
});
export type BacktestCreated = z.infer<typeof backtestCreatedSchema>;
