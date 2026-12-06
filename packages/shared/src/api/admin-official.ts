// Official strategies in the admin panel (Phase 8 PR D, owner decisions D1 and D2): every
// version with its status, saving edited values as the next version (marked not approved), and
// approving one version's values as a separate step.
import { z } from 'zod';
import { adminReasonSchema } from './admin-screens';
import { checkIssueSchema } from './builder';

export const adminOfficialCodeParamsSchema = z.object({
  code: z
    .string()
    .regex(/^official-[a-z0-9-]{1,60}$/)
    .max(80),
});

export const adminOfficialVersionSchema = z.object({
  id: z.string(),
  version: z.number().int(),
  status: z.enum(['unapproved', 'approved']),
  createdAt: z.string(),
  /** Null for a version from the config files (the seed). */
  createdByAdmin: z.string().nullable(),
  changeReason: z.string().nullable(),
  /** For an approved version: the unapproved version whose values it approved. */
  approvesId: z.string().nullable(),
  /** Strategies started on this version that still hold positions or wait to enter. */
  running: z.number().int(),
  definition: z.unknown(),
});
export type AdminOfficialVersion = z.infer<typeof adminOfficialVersionSchema>;

export const adminOfficialListResponseSchema = z.object({
  strategies: z.array(
    z.object({
      code: z.string(),
      name: z.string(),
      newest: adminOfficialVersionSchema.omit({ definition: true }),
      versions: z.number().int(),
    }),
  ),
});
export type AdminOfficialListResponse = z.infer<typeof adminOfficialListResponseSchema>;

export const adminOfficialDetailResponseSchema = z.object({
  code: z.string(),
  versions: z.array(adminOfficialVersionSchema),
});
export type AdminOfficialDetailResponse = z.infer<typeof adminOfficialDetailResponseSchema>;

export const adminOfficialSaveRequestSchema = z.object({
  definition: z.unknown(),
  reason: adminReasonSchema,
});
export const adminOfficialSaveResponseSchema = z.union([
  z.object({ saved: z.literal(true), id: z.string(), version: z.number().int() }),
  z.object({ saved: z.literal(false), issues: z.array(checkIssueSchema) }),
]);

export const adminOfficialApproveRequestSchema = z.object({
  /** The unapproved version whose values are approved. */
  definitionId: z.string().min(1).max(128),
  reason: adminReasonSchema,
});
