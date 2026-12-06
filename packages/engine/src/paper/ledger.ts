// Ledger arithmetic. The ledger is append-only: each line has a kind and a signed amount, its
// effect on available capital. Balances are always derived from the lines, never stored:
//   available = capital + realised P&L - charges - margin in use
// A correction is a new line, never an edit.
export const LEDGER_KINDS = [
  'opening_capital',
  'realised_pnl',
  'settlement',
  'charge',
  'margin_block',
  'margin_release',
  'correction',
  /** A Pro user changed their account's capital in Settings: the signed difference. */
  'capital_change',
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

/** Lines that make up the account's capital (as opposed to P&L, charges and margin). */
export const CAPITAL_KINDS: readonly string[] = ['opening_capital', 'correction', 'capital_change'];

export type LedgerLine = { key: string; kind: LedgerKind; amountPaise: number; note: string };

export type Balances = {
  capitalPaise: number;
  realisedPnlPaise: number;
  chargesPaise: number;
  marginInUsePaise: number;
  availablePaise: number;
};

export function balances(lines: readonly Pick<LedgerLine, 'kind' | 'amountPaise'>[]): Balances {
  let capital = 0;
  let realised = 0;
  let charges = 0;
  let margin = 0;
  for (const l of lines) {
    if (CAPITAL_KINDS.includes(l.kind)) capital += l.amountPaise;
    else if (l.kind === 'realised_pnl' || l.kind === 'settlement') realised += l.amountPaise;
    else if (l.kind === 'charge') charges -= l.amountPaise;
    else margin -= l.amountPaise;
  }
  return {
    capitalPaise: capital,
    realisedPnlPaise: realised,
    chargesPaise: charges,
    marginInUsePaise: margin,
    availablePaise: capital + realised - charges - margin,
  };
}

/**
 * The ledger lines for one fill: realised P&L (on a close), charges, and the change in margin.
 * Keys derive from the leg's idempotency key, so writing the same fill twice adds nothing.
 */
export function fillLines(input: {
  legKey: string;
  kind: 'realised_pnl' | 'settlement';
  realisedPnlPaise: number;
  chargesPaise: number;
  marginBeforePaise: number;
  marginAfterPaise: number;
  label: string;
}): LedgerLine[] {
  const lines: LedgerLine[] = [];
  if (input.realisedPnlPaise !== 0) {
    lines.push({
      key: `${input.legKey}:pnl`,
      kind: input.kind,
      amountPaise: input.realisedPnlPaise,
      note: `${input.kind === 'settlement' ? 'Expiry settlement' : 'Realised P&L'}: ${input.label}`,
    });
  }
  if (input.chargesPaise > 0) {
    lines.push({
      key: `${input.legKey}:charges`,
      kind: 'charge',
      amountPaise: -input.chargesPaise,
      note: `Estimated charges: ${input.label}`,
    });
  }
  const delta = input.marginAfterPaise - input.marginBeforePaise;
  if (delta !== 0) {
    lines.push({
      key: `${input.legKey}:margin`,
      kind: delta > 0 ? 'margin_block' : 'margin_release',
      amountPaise: -delta,
      note: `${delta > 0 ? 'Margin blocked' : 'Margin released'}: ${input.label}`,
    });
  }
  return lines;
}
