// Request and response shapes for the strategy builder (Phase 6): the user's drafts, saving a
// draft as a frozen version, the versions of an own strategy, and a preview of an unsaved
// definition. A draft may hold an invalid definition while the user edits, so it travels as
// plain JSON and is only checked against the strategy schema on save, backtest and start.
import { z } from 'zod';
import { startPreviewResponseSchema } from './strategies';

export { whatIfSchema, type WhatIf } from './what-if';

/** Largest draft definition the API stores, as JSON text. Far above any real strategy. */
export const MAX_DRAFT_BYTES = 64 * 1024;

const draftJson = z
  .unknown()
  .refine((v) => typeof v === 'object' && v !== null && !Array.isArray(v), {
    message: 'A draft is a JSON object.',
  })
  .refine((v) => JSON.stringify(v).length <= MAX_DRAFT_BYTES, {
    message: 'This draft is too large.',
  });

const indexCode = z.string().regex(/^[A-Z0-9]{1,20}$/);
const draftName = z.string().trim().min(1).max(80);

export const draftSummarySchema = z.object({
  id: z.string(),
  /** The code its versions are saved under (`u_...`). */
  code: z.string(),
  name: z.string(),
  index: z.string(),
  updatedAt: z.string(),
  /** The newest saved version, or null before the first save. */
  latestVersion: z.number().int().nullable(),
  latestDefinitionId: z.string().nullable(),
});
export type DraftSummary = z.infer<typeof draftSummarySchema>;

export const draftListResponseSchema = z.object({ drafts: z.array(draftSummarySchema) });
export type DraftListResponse = z.infer<typeof draftListResponseSchema>;

export const draftResponseSchema = draftSummarySchema.extend({
  definition: z.unknown(),
  sourceDefinitionId: z.string().nullable(),
});
export type DraftResponse = z.infer<typeof draftResponseSchema>;

/**
 * A new draft: blank or from a shape preset (`definition`), or a copy of a ready-made strategy
 * or one of the user's own versions (`sourceDefinitionId`). Copying an own version continues
 * that strategy, so its next save is the next version, unless `newStrategy` asks for a copy.
 */
export const createDraftRequestSchema = z
  .object({
    name: draftName,
    index: indexCode,
    definition: draftJson.optional(),
    sourceDefinitionId: z.string().min(1).max(100).optional(),
    /** With an own version: start a separate strategy from it instead of continuing it. */
    newStrategy: z.boolean().optional(),
  })
  .refine((r) => r.definition === undefined || r.sourceDefinitionId === undefined, {
    message: 'Give a definition or a strategy to copy, not both.',
  });
export type CreateDraftRequest = z.infer<typeof createDraftRequestSchema>;

/** Autosave: any of the fields; the definition may be invalid. */
export const updateDraftRequestSchema = z.object({
  name: draftName.optional(),
  index: indexCode.optional(),
  definition: draftJson.optional(),
});
export type UpdateDraftRequest = z.infer<typeof updateDraftRequestSchema>;

export const checkIssueSchema = z.object({
  /** Where in the definition (for example "legs.1.strike"), so the screen can point to a step. */
  path: z.string(),
  code: z.string(),
  message: z.string(),
});
export type CheckIssue = z.infer<typeof checkIssueSchema>;

export const saveVersionResponseSchema = z.object({
  definitionId: z.string(),
  version: z.number().int(),
  /** False when the draft matched the newest version, so no new version was made. */
  created: z.boolean(),
});
export type SaveVersionResponse = z.infer<typeof saveVersionResponseSchema>;

/** Returned with 422 when a draft cannot be saved as a version. */
export const checkFailedResponseSchema = z.object({
  error: z.literal('invalid_strategy'),
  message: z.string(),
  issues: z.array(checkIssueSchema),
});
export type CheckFailedResponse = z.infer<typeof checkFailedResponseSchema>;

export const versionListResponseSchema = z.object({
  versions: z.array(
    z.object({
      definitionId: z.string(),
      version: z.number().int(),
      name: z.string(),
      createdAt: z.string(),
      /** A finished backtest of exactly this version exists, so it may be paper traded. */
      backtested: z.boolean(),
      /** Instances that started on this version, in any state. */
      instances: z.number().int(),
      /** The frozen definition, so a screen can show what changed between versions. */
      definition: z.unknown(),
    }),
  ),
});
export type VersionListResponse = z.infer<typeof versionListResponseSchema>;

export const builderPreviewRequestSchema = z.object({
  definition: draftJson,
  index: indexCode,
  lots: z.number().int().min(1).max(100).optional(),
});
export type BuilderPreviewRequest = z.infer<typeof builderPreviewRequestSchema>;

/**
 * The preview rail: the start preview's figures for the unsaved definition, plus the Check list
 * (schema, logic and index problems, each with the path to fix). Legs and figures are empty
 * only while the legs themselves do not pass the schema; an unfinished entry, exit or rule
 * still gets them.
 */
export const builderPreviewResponseSchema = startPreviewResponseSchema.extend({
  checks: z.array(checkIssueSchema),
});
export type BuilderPreviewResponse = z.infer<typeof builderPreviewResponseSchema>;
