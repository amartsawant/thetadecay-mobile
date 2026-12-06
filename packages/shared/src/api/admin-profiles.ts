// Admin panel, Profiles (Phase 9): reports waiting, public profiles, hide and restore. Hiding
// takes the page down at once, tells the owner why, and closes the open reports on it.
import { z } from 'zod';
import { adminReasonSchema } from './admin-screens';
import { REPORT_REASONS } from './profiles';

export const adminProfileSchema = z.object({
  userId: z.string(),
  handle: z.string(),
  displayName: z.string(),
  bio: z.string(),
  isPublic: z.boolean(),
  hidden: z.boolean(),
  hiddenReason: z.string().nullable(),
  openReports: z.number().int().min(0),
  updatedAt: z.string(),
});
export type AdminProfile = z.infer<typeof adminProfileSchema>;

export const adminReportSchema = z.object({
  id: z.string(),
  profileUserId: z.string(),
  reporterUserId: z.string(),
  reason: z.enum(REPORT_REASONS),
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type AdminReport = z.infer<typeof adminReportSchema>;

export const adminProfileListResponseSchema = z.object({ profiles: z.array(adminProfileSchema) });
export type AdminProfileListResponse = z.infer<typeof adminProfileListResponseSchema>;

export const adminProfileDetailSchema = adminProfileSchema.extend({
  reports: z.array(adminReportSchema),
});
export type AdminProfileDetail = z.infer<typeof adminProfileDetailSchema>;

export const adminProfileQuerySchema = z.object({
  /** reported: profiles with open reports; hidden: taken down; all: search every profile. */
  view: z.enum(['reported', 'hidden', 'all']).default('reported'),
  q: z.string().trim().toLowerCase().max(20).optional(),
});

export const adminProfileDecisionParamsSchema = z.object({
  id: z.string().min(1).max(128),
  decision: z.enum(['hide', 'restore', 'dismiss']),
});
export type AdminProfileDecision = z.infer<typeof adminProfileDecisionParamsSchema>['decision'];

export const adminProfileDecisionRequestSchema = z.object({ reason: adminReasonSchema });
