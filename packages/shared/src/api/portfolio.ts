// Portfolio and the P&L calendar. Shared by the API (validates) and the web app (types).
// Money in integer paise. Charges are positive amounts paid.
import { z } from 'zod';
import { balancesSchema, positionViewSchema } from './strategies';

const paise = z.number().int();
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const dayPnlSchema = z.object({
  date: isoDate,
  realisedPaise: paise,
  chargesPaise: paise,
  /** Realised minus charges. Open positions are not counted (amar, 2 Dec 2026). */
  netPaise: paise,
});
export type DayPnl = z.infer<typeof dayPnlSchema>;

export const portfolioResponseSchema = z.object({
  balances: balancesSchema,
  /** Open legs at their last price. Null when a price is missing. */
  unrealisedPaise: paise.nullable(),
  /** Capital + realised - charges + unrealised (unrealised counted as 0 when unknown). */
  equityPaise: paise,
  positions: z.array(
    positionViewSchema.extend({ instanceId: z.string(), strategyName: z.string() }),
  ),
  /** Equity at each trading day's close, oldest first; today uses the live mark. */
  curve: z.array(z.object({ date: isoDate, equityPaise: paise })),
});
export type PortfolioResponse = z.infer<typeof portfolioResponseSchema>;

export const calendarQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
});

export const calendarResponseSchema = z.object({
  month: z.string(),
  today: isoDate,
  days: z.array(dayPnlSchema),
  total: dayPnlSchema.omit({ date: true }),
});
export type CalendarResponse = z.infer<typeof calendarResponseSchema>;

export const dayQuerySchema = z.object({ date: isoDate });

export const dayDetailResponseSchema = z.object({
  date: isoDate,
  strategies: z.array(
    dayPnlSchema.omit({ date: true }).extend({ instanceId: z.string(), strategyName: z.string() }),
  ),
  total: dayPnlSchema.omit({ date: true }),
});
export type DayDetailResponse = z.infer<typeof dayDetailResponseSchema>;
