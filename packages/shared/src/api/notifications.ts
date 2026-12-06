// The notifications inbox and web push subscriptions. Shared by the API (validates) and the
// web app (types).
import { z } from 'zod';

export const notificationViewSchema = z.object({
  id: z.string(),
  type: z.string(),
  category: z.enum(['action', 'update', 'activity']),
  title: z.string(),
  body: z.string(),
  link: z.string(),
  critical: z.boolean(),
  count: z.number().int(),
  read: z.boolean(),
  instanceId: z.string().nullable(),
  at: z.string(),
});
export type NotificationView = z.infer<typeof notificationViewSchema>;

export const notificationsQuerySchema = z.object({
  /** inbox: what reaches the bell (Action needed and Updates); activity: the record. */
  filter: z.enum(['all', 'inbox', 'needs_you', 'activity']).default('all'),
  before: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
});

export const notificationsResponseSchema = z.object({
  items: z.array(notificationViewSchema),
  unread: z.number().int(),
  nextBefore: z.string().nullable(),
});
export type NotificationsResponse = z.infer<typeof notificationsResponseSchema>;

export const unreadResponseSchema = z.object({ unread: z.number().int() });

export const markReadRequestSchema = z.union([
  z.object({
    ids: z
      .array(z.string().regex(/^\d{1,18}$/))
      .min(1)
      .max(100),
  }),
  z.object({ all: z.literal(true) }),
  // Everything about one strategy, when its page is opened.
  z.object({ instanceId: z.uuid() }),
]);

export const markReadResponseSchema = z.object({
  unread: z.number().int(),
  /** How many this call marked; the page refreshes the bell only when it is above 0. */
  marked: z.number().int(),
});
export type MarkReadResponse = z.infer<typeof markReadResponseSchema>;

export const pushKeyResponseSchema = z.object({ publicKey: z.string().nullable() });

const base64url = z.string().regex(/^[A-Za-z0-9_-]+=*$/);
export const pushSubscriptionRequestSchema = z.object({
  endpoint: z
    .url()
    .max(1_000)
    .refine((u) => u.startsWith('https://'), 'must be https'),
  keys: z.object({ p256dh: base64url.min(20).max(200), auth: base64url.min(8).max(100) }),
});
export const pushRemoveRequestSchema = z.object({ endpoint: z.url().max(1_000) });
