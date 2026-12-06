// Approval and manual-adjustment guardrails. Decision register row 5 ("Assumed"): proposals
// expire after 15 minutes. The slippage guard is a PLACEHOLDER marked `unapproved`, from the
// approved Phase 4 plan, until the owner gives a figure.
export const APPROVALS = {
  status: 'unapproved',
  /** A proposal not answered within this time is recorded as expired, never as approved. */
  expiryMinutes: 15,
  /**
   * On approval, each order's price is compared with the price it was proposed at. A move
   * larger than this share (in bps, 200 = 2%) refuses the approval and makes a fresh proposal.
   */
  maxSlippageBps: 200,
} as const;
