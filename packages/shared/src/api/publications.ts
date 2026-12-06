// Publishing a builder strategy (Phase 6 layer 3). The author submits one saved version with a
// short summary; it is listed for others only once an admin approves it (Phase 8). A listing
// shows the strategy and the period Optiq backtested it over, never result figures. Copying a
// listing makes the copier's own draft (POST /v1/published/:id/copy).
import { z } from 'zod';
import { strategyShapeSchema } from './strategies';

export const publicationStatusSchema = z.enum([
  'submitted',
  'approved',
  'rejected',
  'withdrawn',
  // Taken down by Optiq after being listed (Phase 8), with a reason.
  'hidden',
]);
export type PublicationStatus = z.infer<typeof publicationStatusSchema>;

export const publishRequestSchema = z.object({
  /** One of the user's own saved versions (`u_...@n`). */
  definitionId: z.string().min(1).max(100),
  summary: z.string().trim().min(1).max(280),
});
export type PublishRequest = z.infer<typeof publishRequestSchema>;

/** The author's own submissions, any status. */
export const ownPublicationSchema = z.object({
  id: z.string(),
  definitionId: z.string(),
  code: z.string(),
  version: z.number().int(),
  name: z.string(),
  index: z.string(),
  summary: z.string(),
  status: publicationStatusSchema,
  testedFrom: z.string(),
  testedTo: z.string(),
  submittedAt: z.string(),
  decidedAt: z.string().nullable(),
  /** Why Optiq did not approve or took down the listing (Phase 8). */
  decisionReason: z.string().nullable(),
});
export type OwnPublication = z.infer<typeof ownPublicationSchema>;

export const ownPublicationListResponseSchema = z.object({
  publications: z.array(ownPublicationSchema),
});
export type OwnPublicationListResponse = z.infer<typeof ownPublicationListResponseSchema>;

/** Why a version cannot be published yet, each with its own plain reason. */
export const publishCheckSchema = z.object({
  definitionId: z.string(),
  /** Needs a finished backtest of this version over at least this many months. */
  minBacktestMonths: z.number().int(),
  /** The longest finished backtest of this version, or null when there is none. */
  longestBacktest: z.object({ from: z.string(), to: z.string() }).nullable(),
  /** That backtest covers at least the minimum. */
  backtestLongEnough: z.boolean(),
  /** A submitted or approved listing of this strategy, which must be withdrawn first. */
  live: ownPublicationSchema.nullable(),
  /** The newest listing of this strategy that Optiq did not approve or took down, with why. */
  lastDecision: ownPublicationSchema.nullable(),
  ready: z.boolean(),
  reasons: z.array(z.string()),
});
export type PublishCheck = z.infer<typeof publishCheckSchema>;

/** An approved listing, as everyone sees it. The author is not named. */
export const listingSchema = z.object({
  id: z.string(),
  name: z.string(),
  index: z.string(),
  summary: z.string(),
  version: z.number().int(),
  testedFrom: z.string(),
  testedTo: z.string(),
  listedAt: z.string(),
  /** True for the signed-in user's own listing. */
  own: z.boolean(),
  /** The listed version's payoff shape, for the list's small picture. */
  shape: strategyShapeSchema.default(null),
  uncappedLoss: z.boolean().default(false),
  /**
   * The author's public handle, only when the author has a public profile with its
   * "Published strategies" section on (Phase 9, Q1). Otherwise the author is not named.
   */
  authorHandle: z.string().nullable(),
});
export type Listing = z.infer<typeof listingSchema>;

export const listingListResponseSchema = z.object({ listings: z.array(listingSchema) });
export type ListingListResponse = z.infer<typeof listingListResponseSchema>;

export const listingResponseSchema = listingSchema.extend({ definition: z.unknown() });
export type ListingResponse = z.infer<typeof listingResponseSchema>;
