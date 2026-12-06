// The main paper fund: every run draws its margin from it, with no capital set per run. A run
// keeps a buffer on top of its margin free for its own adjustments, so the free fund is what
// the ledger has available less the buffers other runs keep. An entry needs its margin, its
// buffer and its charges; an adjustment needs only the extra margin and charges, and may use
// its own buffer for them.

/** The buffer a run keeps for this much margin. */
export function bufferPaise(marginPaise: number, bufferBps: number): number {
  return Math.ceil((Math.max(0, marginPaise) * bufferBps) / 10_000);
}

/** What a run can draw on: the ledger's available money less other runs' buffers. */
export function freeFundPaise(
  availablePaise: number,
  otherMarginPaise: number,
  bufferBps: number,
): number {
  return availablePaise - bufferPaise(otherMarginPaise, bufferBps);
}

export type FundNeed = {
  entry: boolean;
  marginBeforePaise: number;
  marginAfterPaise: number;
  chargesPaise: number;
  bufferBps: number;
};

/** The money an entry or adjustment needs from the free fund. */
export function fundNeedPaise(n: FundNeed): number {
  const extra = Math.max(0, n.marginAfterPaise - n.marginBeforePaise) + n.chargesPaise;
  return extra + (n.entry ? bufferPaise(n.marginAfterPaise, n.bufferBps) : 0);
}

/**
 * The most lots (times the strategy's lots) whose entry fits the free fund, when margin and
 * charges grow in line with lots. 0 when even one does not fit.
 */
export function lotsThatFit(
  freePaise: number,
  perLot: { marginPaise: number; chargesPaise: number },
  bufferBps: number,
  maxLots: number,
): number {
  const one = perLot.marginPaise + bufferPaise(perLot.marginPaise, bufferBps) + perLot.chargesPaise;
  if (one <= 0) return maxLots;
  return Math.max(0, Math.min(maxLots, Math.floor(freePaise / one)));
}
