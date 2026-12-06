// Backtest history coverage, per index: what the Data source and Backtest screens show.
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const historyCoverageSchema = z.object({
  indexes: z.array(
    z.object({
      index: z.string(),
      name: z.string(),
      /** Null when nothing is imported for this index yet. */
      firstDate: isoDate.nullable(),
      lastDate: isoDate.nullable(),
      tradingDays: z.number().int().nonnegative(),
      /** Weekdays between first and last with no data: exchange holidays, or missing files. */
      missingWeekdays: z.number().int().nonnegative(),
      sources: z.array(z.object({ name: z.string(), quality: z.string() })),
    }),
  ),
});
export type HistoryCoverage = z.infer<typeof historyCoverageSchema>;
