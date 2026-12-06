// Public profiles (Phase 9). A profile is off until its owner turns it on. The public page
// shows only what the owner switched on, and never an amount: the P&L heatmap is a colour
// band per day (-4 to 4), worked out inside the database from the user's own days.
// Contact links are typed as handles; Optiq builds the address, so a profile cannot carry a
// link to anywhere else.
import { z } from 'zod';

export const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;

export const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(HANDLE_PATTERN, 'Use 3 to 20 lower case letters, digits or underscores.');

/** Each platform: the handle it accepts and the address Optiq builds from it. */
export const LINK_PLATFORMS = {
  instagram: {
    label: 'Instagram',
    pattern: /^[A-Za-z0-9._]{1,30}$/,
    url: (h: string) => `https://www.instagram.com/${h}`,
  },
  x: { label: 'X', pattern: /^[A-Za-z0-9_]{1,15}$/, url: (h: string) => `https://x.com/${h}` },
  youtube: {
    label: 'YouTube',
    pattern: /^[A-Za-z0-9._-]{3,30}$/,
    url: (h: string) => `https://www.youtube.com/@${h}`,
  },
  telegram: {
    label: 'Telegram',
    pattern: /^[A-Za-z][A-Za-z0-9_]{4,31}$/,
    url: (h: string) => `https://t.me/${h}`,
  },
  linkedin: {
    label: 'LinkedIn',
    pattern: /^[A-Za-z0-9-]{3,100}$/,
    url: (h: string) => `https://www.linkedin.com/in/${h}`,
  },
  github: {
    label: 'GitHub',
    pattern: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/,
    url: (h: string) => `https://github.com/${h}`,
  },
} as const;

export type LinkPlatform = keyof typeof LINK_PLATFORMS;
export const LINK_PLATFORM_KEYS = Object.keys(LINK_PLATFORMS) as LinkPlatform[];

function linkHandle(platform: LinkPlatform) {
  return z
    .string()
    .trim()
    .transform((s) => s.replace(/^@/, ''))
    .refine((s) => LINK_PLATFORMS[platform].pattern.test(s), {
      message: `Type your ${LINK_PLATFORMS[platform].label} handle, not a web address.`,
    });
}

export const profileLinksSchema = z
  .object({
    instagram: linkHandle('instagram'),
    x: linkHandle('x'),
    youtube: linkHandle('youtube'),
    telegram: linkHandle('telegram'),
    linkedin: linkHandle('linkedin'),
    github: linkHandle('github'),
  })
  .partial()
  .strict();
export type ProfileLinks = z.infer<typeof profileLinksSchema>;

/** Cartoon profile pictures drawn by the web app; null shows initials. */
export const AVATAR_KEYS = ['m1', 'm2', 'm3', 'm4', 'm5', 'f1', 'f2', 'f3', 'f4', 'f5'] as const;
export type AvatarKey = (typeof AVATAR_KEYS)[number];
export const avatarSchema = z.enum(AVATAR_KEYS).nullable();

export const profileSectionsSchema = z.object({
  links: z.boolean(),
  heatmap: z.boolean(),
  strategies: z.boolean(),
  published: z.boolean(),
});
export type ProfileSections = z.infer<typeof profileSectionsSchema>;

export const saveProfileRequestSchema = z
  .object({
    handle: handleSchema,
    displayName: z.string().trim().min(1).max(50),
    bio: z.string().trim().max(160),
    links: profileLinksSchema,
    sections: profileSectionsSchema,
    isPublic: z.boolean(),
    /** Left out by older clients: keeps initials. */
    avatar: avatarSchema.default(null),
  })
  .strict();
export type SaveProfileRequest = z.infer<typeof saveProfileRequestSchema>;

/** The owner's own profile, as Settings shows it. */
export const ownProfileSchema = z.object({
  handle: z.string(),
  displayName: z.string(),
  bio: z.string(),
  links: profileLinksSchema,
  sections: profileSectionsSchema,
  avatar: avatarSchema,
  isPublic: z.boolean(),
  /** Taken down by Optiq, with the reason; the page stays hidden until Optiq restores it. */
  hiddenByOptiq: z.boolean(),
  hiddenReason: z.string().nullable(),
  /** When the handle can next be changed (once every 30 days); null means now. */
  handleChangeableFrom: z.string().nullable(),
  updatedAt: z.string(),
});
export type OwnProfile = z.infer<typeof ownProfileSchema>;

export const ownProfileResponseSchema = z.object({ profile: ownProfileSchema.nullable() });
export type OwnProfileResponse = z.infer<typeof ownProfileResponseSchema>;

export const handleCheckResponseSchema = z.object({
  handle: z.string(),
  available: z.boolean(),
  reason: z.string().nullable(),
});
export type HandleCheckResponse = z.infer<typeof handleCheckResponseSchema>;

export const heatmapBandSchema = z.number().int().min(-4).max(4);

export const publicLinkSchema = z.object({
  platform: z.enum(['instagram', 'x', 'youtube', 'telegram', 'linkedin', 'github']),
  label: z.string(),
  handle: z.string(),
  url: z.string(),
});
export type PublicLink = z.infer<typeof publicLinkSchema>;

/** Everything a stranger can see. Sections the owner switched off are null. */
export const publicProfileSchema = z.object({
  handle: z.string(),
  displayName: z.string(),
  bio: z.string(),
  avatar: avatarSchema,
  /** Month the account was made, `YYYY-MM` (IST). */
  joined: z.string(),
  links: z.array(publicLinkSchema).nullable(),
  /** One entry per day with something open, last 12 months, before today (IST). */
  heatmap: z
    .object({
      from: z.string(),
      to: z.string(),
      days: z.array(z.object({ date: z.string(), band: heatmapBandSchema })),
    })
    .nullable(),
  strategies: z
    .array(
      z.object({
        /** The strategy's name when it is official or a published listing, else null. */
        name: z.string().nullable(),
        kind: z.enum(['official', 'published', 'private']),
        listingId: z.string().nullable(),
        index: z.string(),
        status: z.enum(['running', 'paused']),
        runningWeeks: z.number().int().min(0),
      }),
    )
    .nullable(),
  published: z
    .array(
      z.object({
        listingId: z.string(),
        name: z.string(),
        version: z.number().int(),
        index: z.string(),
        listedOn: z.string(),
      }),
    )
    .nullable(),
});
export type PublicProfile = z.infer<typeof publicProfileSchema>;

export const REPORT_REASONS = [
  'spam',
  'impersonation',
  'offensive',
  'misleading_claims',
  'other',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const reportProfileRequestSchema = z
  .object({
    reason: z.enum(REPORT_REASONS),
    note: z.string().trim().max(280).optional(),
  })
  .strict()
  .refine((r) => r.reason !== 'other' || (r.note !== undefined && r.note.length > 0), {
    message: 'Say what is wrong.',
    path: ['note'],
  });
export type ReportProfileRequest = z.infer<typeof reportProfileRequestSchema>;

/** The public link list, in a fixed order, from the stored handles. */
export function publicLinks(links: ProfileLinks): PublicLink[] {
  return LINK_PLATFORM_KEYS.flatMap((p) => {
    const h = links[p];
    if (!h || !LINK_PLATFORMS[p].pattern.test(h)) return [];
    return [
      { platform: p, label: LINK_PLATFORMS[p].label, handle: h, url: LINK_PLATFORMS[p].url(h) },
    ];
  });
}
