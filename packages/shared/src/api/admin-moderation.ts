// Admin screens (Phase 8 PR C): listings to review, actions on a user's strategies, ledger
// corrections, Needs your help across users, backtest jobs, and backtest history.
import { z } from 'zod';
import { adminReasonSchema } from './admin-screens';

export const adminIdParamsSchema = z.object({ id: z.string().min(1).max(128) });

export const adminListingStatusSchema = z.enum([
  'submitted',
  'approved',
  'rejected',
  'withdrawn',
  'hidden',
]);
export const adminListingQuerySchema = z.object({
  status: adminListingStatusSchema.default('submitted'),
});

export const adminListingSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  code: z.string(),
  version: z.number().int(),
  index: z.string(),
  summary: z.string(),
  status: adminListingStatusSchema,
  testedFrom: z.string(),
  testedTo: z.string(),
  submittedAt: z.string(),
  decidedAt: z.string().nullable(),
  decisionReason: z.string().nullable(),
});
export type AdminListing = z.infer<typeof adminListingSchema>;
export const adminListingListResponseSchema = z.object({ listings: z.array(adminListingSchema) });
export const adminListingDetailResponseSchema = adminListingSchema.extend({
  definition: z.unknown(),
});
export type AdminListingDetail = z.infer<typeof adminListingDetailResponseSchema>;

/** approve: submitted to listed. reject: submitted to not approved. hide / restore: listed and back. */
export const adminListingDecisionSchema = z.enum(['approve', 'reject', 'hide', 'restore']);
export type AdminListingDecision = z.infer<typeof adminListingDecisionSchema>;
export const adminListingDecisionParamsSchema = z.object({
  id: z.string().min(1).max(128),
  decision: adminListingDecisionSchema,
});

/** What an admin may do to one of a user's strategies: the user's own lifecycle commands. */
export const adminInstanceCommandSchema = z.enum(['pause', 'resume', 'stop', 'emergency_exit']);
export const adminInstanceCommandRequestSchema = z.object({
  command: adminInstanceCommandSchema,
  reason: adminReasonSchema,
});

export const adminLedgerCorrectionRequestSchema = z.object({
  /** Paise, non-zero, at most ₹1 crore either way. */
  amountPaise: z
    .number()
    .int()
    .refine((n) => n !== 0 && Math.abs(n) <= 1_000_000_000, 'a non-zero amount up to ₹1 crore'),
  note: z.string().trim().min(3).max(120),
  reason: adminReasonSchema,
  /** A fresh id from the browser, so a retried request adds the line once. */
  requestId: z.uuid(),
});

export const adminNeedsHelpResponseSchema = z.object({
  instances: z.array(
    z.object({
      id: z.string(),
      userId: z.string(),
      email: z.string(),
      name: z.string(),
      index: z.string(),
      statusReason: z.string().nullable(),
      since: z.string(),
      openLegs: z.array(
        z.object({
          legId: z.string(),
          instrumentKey: z.string(),
          side: z.string(),
          lots: z.number().int(),
        }),
      ),
    }),
  ),
});
export type AdminNeedsHelpResponse = z.infer<typeof adminNeedsHelpResponseSchema>;

export const adminBacktestQuerySchema = z.object({
  status: z.enum(['queued', 'running', 'done', 'failed']).optional(),
});
export const adminBacktestListResponseSchema = z.object({
  jobs: z.array(
    z.object({
      id: z.string(),
      userId: z.string(),
      definitionId: z.string(),
      index: z.string(),
      from: z.string(),
      to: z.string(),
      status: z.enum(['queued', 'running', 'done', 'failed']),
      error: z.string().nullable(),
      createdAt: z.string(),
      finishedAt: z.string().nullable(),
    }),
  ),
});
export type AdminBacktestListResponse = z.infer<typeof adminBacktestListResponseSchema>;
export const adminBacktestActionParamsSchema = z.object({
  id: z.string().min(1).max(128),
  action: z.enum(['retry', 'cancel']),
});

export const adminHistoryResponseSchema = z.object({
  indexes: z.array(
    z.object({
      index: z.string(),
      days: z.number().int(),
      firstDay: z.string(),
      lastDay: z.string(),
      lastImportAt: z.string(),
      dataVersions: z.array(z.string()),
      /** Weekdays between the first and last day with no file (holidays included). */
      missingWeekdays: z.array(z.string()),
    }),
  ),
});
export type AdminHistoryResponse = z.infer<typeof adminHistoryResponseSchema>;
