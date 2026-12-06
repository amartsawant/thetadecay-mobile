// Request and response shapes for the signed-in user's own account: /v1/me, onboarding,
// sessions and notification settings. Shared by the API (validates) and the web app (types).
import { z } from 'zod';

export const planCodeSchema = z.enum(['free', 'pro']);

export const errorResponseSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export const paperAccountSchema = z.object({
  startingCapitalPaise: z.number().int(),
  /** The account's capital now: the opening amount plus any changes made in Settings. */
  capitalPaise: z.number().int(),
  createdAt: z.string(),
});

export const meResponseSchema = z.object({
  user: z.object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    emailVerified: z.boolean(),
  }),
  plan: z.object({
    code: planCodeSchema,
    maxRunning: z.number().int(),
    running: z.number().int(),
    indexes: z.union([z.array(z.string()), z.literal('any')]),
    readyMadeOnly: z.boolean(),
    /** May change the paper account's capital in Settings (Pro). */
    changeCapital: z.boolean(),
    /** May save private builder drafts (Free too); versions, backtests and publishing are Pro. */
    saveDrafts: z.boolean(),
  }),
  onboarded: z.boolean(),
  paperAccount: paperAccountSchema.nullable(),
});
export type MeResponse = z.infer<typeof meResponseSchema>;

export const onboardingConfigResponseSchema = z.object({
  capital: z.object({
    status: z.string(),
    minPaise: z.number().int(),
    maxPaise: z.number().int(),
    defaultPaise: z.number().int(),
    stepPaise: z.number().int(),
    presetsPaise: z.array(z.number().int()),
  }),
  disclosure: z.object({
    version: z.string(),
    status: z.string(),
    title: z.string(),
    points: z.array(z.string()),
  }),
});
export type OnboardingConfigResponse = z.infer<typeof onboardingConfigResponseSchema>;

export const onboardingRequestSchema = z.object({
  startingCapitalPaise: z.number().int().positive(),
  disclosureVersion: z.string().min(1).max(64),
  acceptDisclosure: z.literal(true),
});
export type OnboardingRequest = z.infer<typeof onboardingRequestSchema>;

export const onboardingResponseSchema = z.object({
  paperAccount: paperAccountSchema,
  created: z.boolean(),
});
export type OnboardingResponse = z.infer<typeof onboardingResponseSchema>;

export const sessionItemSchema = z.object({
  id: z.string(),
  current: z.boolean(),
  userAgent: z.string().nullable(),
  ipAddress: z.string().nullable(),
  createdAt: z.string(),
  lastActiveAt: z.string(),
});
export const sessionListResponseSchema = z.object({ sessions: z.array(sessionItemSchema) });
export type SessionItem = z.infer<typeof sessionItemSchema>;
export type SessionListResponse = z.infer<typeof sessionListResponseSchema>;

export const sessionIdParamsSchema = z.object({ id: z.string().min(1).max(128) });

export const notificationSettingSchema = z.object({
  type: z.string(),
  channel: z.enum(['in_app', 'email', 'push']),
  enabled: z.boolean(),
});
export const notificationSettingsResponseSchema = z.object({
  settings: z.array(notificationSettingSchema.extend({ label: z.string() })),
});
export const notificationSettingsUpdateSchema = z.object({
  settings: z.array(notificationSettingSchema).min(1).max(50),
});
export type NotificationSettingsResponse = z.infer<typeof notificationSettingsResponseSchema>;
export type NotificationSettingsUpdate = z.infer<typeof notificationSettingsUpdateSchema>;

export const okResponseSchema = z.object({ ok: z.literal(true) });

export const signInOptionsResponseSchema = z.object({ google: z.boolean() });
export type SignInOptionsResponse = z.infer<typeof signInOptionsResponseSchema>;

/** POST /v1/paper/capital: the account's new capital (Pro only). */
export const capitalChangeRequestSchema = z.object({
  capitalPaise: z.number().int().positive(),
});
export type CapitalChangeRequest = z.infer<typeof capitalChangeRequestSchema>;
