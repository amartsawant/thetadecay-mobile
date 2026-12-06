// Admin screens (Phase 8 PR B): overview, users, one user's detail, actions, audit log.
import { z } from 'zod';
import { feedHealthSchema } from '../market';

/** Every admin write carries a reason (stored in the admin audit log, shown to nobody else). */
export const adminReasonSchema = z.string().trim().min(3).max(300);
export const adminReasonRequestSchema = z.object({ reason: adminReasonSchema });
export const adminStaffRequestSchema = z.object({ staff: z.boolean(), reason: adminReasonSchema });
export const adminUserIdParamsSchema = z.object({ id: z.string().min(1).max(128) });

const count = z.number().int().min(0);

export const adminOverviewResponseSchema = z.object({
  at: z.string(),
  services: z.object({ postgres: z.enum(['ok', 'down']), redis: z.enum(['ok', 'down']) }),
  feed: feedHealthSchema.nullable(),
  users: z.object({ total: count, last7Days: count, disabled: count, staff: count }),
  instances: z.record(z.string(), count),
  needsHelp: count,
  backtests: z.object({ queued: count, running: count, failedLast24h: count }),
  listingsToReview: count,
  /** Public profiles with open reports (Phase 9). */
  profilesReported: count,
  history: z.array(z.object({ index: z.string(), lastDay: z.string(), days: count })),
});
export type AdminOverviewResponse = z.infer<typeof adminOverviewResponseSchema>;

export const adminUserListQuerySchema = z.object({
  q: z.string().trim().max(254).optional(),
  status: z.enum(['active', 'disabled']).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});

export const adminUserRowSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string(),
  plan: z.enum(['free', 'pro']),
  staff: z.boolean(),
  status: z.enum(['active', 'disabled']),
  createdAt: z.string(),
  running: count,
});
export type AdminUserRow = z.infer<typeof adminUserRowSchema>;

export const adminUserListResponseSchema = z.object({
  users: z.array(adminUserRowSchema),
  page: z.number().int(),
  more: z.boolean(),
});
export type AdminUserListResponse = z.infer<typeof adminUserListResponseSchema>;

export const adminUserDetailResponseSchema = z.object({
  user: adminUserRowSchema.extend({ emailVerified: z.boolean(), signedInDevices: count }),
  paper: z
    .object({ startingCapitalPaise: z.number().int(), ledgerBalancePaise: z.number().int() })
    .nullable(),
  instances: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      code: z.string(),
      version: z.number().int(),
      official: z.boolean(),
      index: z.string(),
      mode: z.string(),
      status: z.string(),
      statusReason: z.string().nullable(),
      lots: z.number().int(),
      capitalPaise: z.number().int(),
      createdAt: z.string(),
    }),
  ),
  orders: z.array(
    z.object({
      id: z.string(),
      instanceId: z.string(),
      instrumentKey: z.string(),
      side: z.string(),
      lots: z.number().int(),
      status: z.string(),
      reason: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  ledger: z.array(
    z.object({
      id: z.string(),
      instanceId: z.string().nullable(),
      kind: z.string(),
      amountPaise: z.number().int(),
      note: z.string(),
      createdAt: z.string(),
    }),
  ),
  journal: z.array(
    z.object({
      instanceId: z.string(),
      seq: z.number().int(),
      type: z.string(),
      summary: z.string(),
      createdAt: z.string(),
    }),
  ),
  activity: z.array(z.object({ action: z.string(), createdAt: z.string() })),
});
export type AdminUserDetailResponse = z.infer<typeof adminUserDetailResponseSchema>;

export const adminAuditQuerySchema = z.object({
  user: z.string().trim().max(128).optional(),
  action: z.string().trim().max(64).optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  before: z.coerce.number().int().positive().optional(),
});

export const adminAuditResponseSchema = z.object({
  entries: z.array(
    z.object({
      id: z.number().int(),
      admin: z.string().nullable(),
      action: z.string(),
      targetUserId: z.string().nullable(),
      targetId: z.string().nullable(),
      reason: z.string().nullable(),
      ipAddress: z.string().nullable(),
      details: z.record(z.string(), z.unknown()),
      createdAt: z.string(),
    }),
  ),
  /** Pass as `before` for the next page; null on the last page. */
  next: z.number().int().nullable(),
});
export type AdminAuditResponse = z.infer<typeof adminAuditResponseSchema>;
