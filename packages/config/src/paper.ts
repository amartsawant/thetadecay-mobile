// Paper-trading assumptions: the fill model, charges and margin. All PLACEHOLDERS marked
// `unapproved` until the owner signs them off (decision register rows 6 and 7). They are shown to
// users as "estimates" and every fill and ledger entry records which version produced it.
//
// Rates are integers. `perTenMillion` means parts per 10,000,000 (1 = 0.00001%), so rates such
// as 0.03503% (3,503) stay exact without floats.

export const FILL_MODEL = {
  status: 'unapproved',
  version: 'fill-v1',
  /** Live: latest traded price; backtest: candle close. Then this many ticks against the user. */
  slippageTicks: 2,
} as const;

export const CHARGES = {
  status: 'unapproved',
  version: 'charges-v1',
  /** Flat brokerage per executed order leg. */
  brokeragePerOrderPaise: 2_000,
  /** Securities transaction tax on the sell side, on premium. */
  sttSellPerTenMillion: 10_000,
  /** Exchange transaction charges on premium, by exchange. */
  exchangePerTenMillion: { NSE: 3_503, BSE: 3_250 },
  /** SEBI turnover fee on premium. */
  sebiPerTenMillion: 10,
  /** Stamp duty on the buy side, on premium. */
  stampBuyPerTenMillion: 300,
  /** GST on brokerage, exchange charges and the SEBI fee, in basis points. */
  gstBps: 1_800,
} as const;

export const MARGIN = {
  status: 'unapproved',
  version: 'margin-v2',
  /**
   * A sold option without a hedge blocks this share of the underlying's value, in bps. Only the
   * larger of the sold-call and sold-put sides of an expiry is charged (margin-v2). To be
   * calibrated against broker-calculator figures for four sample positions (amar, 29 Nov 2026).
   */
  nakedShortBps: 1_200,
} as const;

/**
 * How each run draws on the main paper fund (owner decision, 1 Dec 2026): no capital is set per
 * run. A run takes its margin from the fund when it enters and keeps a buffer free on top for
 * its adjustments; an adjustment may use that buffer and anything else that is free.
 */
export const FUNDS = {
  status: 'approved',
  /** The buffer a run keeps on top of its margin, in bps of that margin (2000 = 20%). */
  marginBufferBps: 2_000,
  /** The start screen pre-fills maximum loss at the stop loss plus this share, in bps. */
  maxLossCushionBps: 2_000,
} as const;
