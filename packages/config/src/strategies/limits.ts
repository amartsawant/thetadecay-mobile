// Strategy complexity limits and the per-instance lot cap. PLACEHOLDERS marked `unapproved`
// until the owner signs them off. Every rule enters the shard's trigger index, so these also
// protect the 50,000-instance target.
import type { ComplexityLimits } from '@optiq/shared';

export const STRATEGY_LIMITS = {
  status: 'unapproved',
  maxLegs: 6,
  maxRules: 10,
  maxLots: 10,
} as const satisfies ComplexityLimits & { status: string };

/**
 * Builder drafts a user may keep at once, so one account cannot fill the database; saved
 * versions are not counted. Set by amar, 29 Nov 2026.
 */
export const BUILDER_LIMITS = {
  status: 'approved',
  maxDrafts: 20,
} as const;

/**
 * Publishing a builder strategy (build reference BP-3; Phase 6 plan, decision 5). A version
 * may be submitted once a finished backtest of exactly that version covers at least this many
 * months, and is listed for others only after an admin approves it (Phase 8). The six-month
 * figure is the build reference's assumption, kept as planned (amar, 29 Nov 2026), and stays
 * marked unapproved until amar signs it off. The summary is the author's own short text.
 */
export const PUBLISH_RULES = {
  status: 'unapproved',
  minBacktestMonths: 6,
  maxSummaryChars: 280,
} as const;
