// Admin panel API (Phase 8), under /admin/api. Separate from the user API: its own sign-in,
// its own cookie, and none of these routes accept a user session.
import { z } from 'zod';

export const ADMIN_PASSWORD_MIN = 14;
export const ADMIN_PASSWORD_MAX = 128;

const code = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'a 6-digit code');
const recoveryCode = z.string().trim().min(10).max(20);
const email = z
  .email()
  .max(254)
  .transform((e) => e.trim().toLowerCase());

export const adminSignInRequestSchema = z
  .object({
    email,
    password: z.string().min(1).max(ADMIN_PASSWORD_MAX),
    code: code.optional(),
    recoveryCode: recoveryCode.optional(),
  })
  .refine((b) => (b.code === undefined) !== (b.recoveryCode === undefined), {
    message: 'give either the code or a recovery code',
    path: ['code'],
  });
export type AdminSignInRequest = z.infer<typeof adminSignInRequestSchema>;

export const adminSetupStartRequestSchema = z.object({ token: z.string().min(20).max(100) });
export type AdminSetupStartResponse = { email: string; secret: string; otpauthUri: string };

export const adminSetupFinishRequestSchema = z.object({
  token: z.string().min(20).max(100),
  password: z.string().min(ADMIN_PASSWORD_MIN).max(ADMIN_PASSWORD_MAX),
  code,
});
export type AdminSetupFinishResponse = { recoveryCodes: string[] };

export const adminStepUpRequestSchema = z.object({ code });

export const adminLevelSchema = z.enum(['owner', 'viewer']);
export type AdminLevel = z.infer<typeof adminLevelSchema>;

export const adminMeResponseSchema = z.object({
  email: z.string(),
  level: adminLevelSchema,
  /** Until when the last fresh code counts; writes need one from the last 5 minutes. */
  steppedUpUntil: z.string().nullable(),
  sessionExpiresAt: z.string(),
});
export type AdminMeResponse = z.infer<typeof adminMeResponseSchema>;

export const adminSessionIdParamsSchema = z.object({ id: z.uuid() });

export const adminSessionListResponseSchema = z.object({
  sessions: z.array(
    z.object({
      id: z.string(),
      current: z.boolean(),
      ipAddress: z.string().nullable(),
      userAgent: z.string().nullable(),
      createdAt: z.string(),
      lastSeenAt: z.string(),
    }),
  ),
});
export type AdminSessionListResponse = z.infer<typeof adminSessionListResponseSchema>;
