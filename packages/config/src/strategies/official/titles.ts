// New titles for the official strategies, in trading terms (owner decision, 1 Dec 2026):
// structure plus its defining values. A stored version never changes, so the seed adds the next
// version of each with only the name changed, copied from the newest stored version, and only
// while that version still has the old name. So it runs once, and never undoes a name an admin
// gives later. The numbers are the current placeholder values; an admin edit that changes one
// changes the title in the same new version.
export type OfficialRename = { code: string; from: string; to: string };

export const OFFICIAL_RENAMES: readonly OfficialRename[] = [
  {
    code: 'official-45dte-positional',
    from: '45 DTE positional',
    to: '45 DTE short strangle · 4% OTM, with rolls',
  },
  {
    code: 'official-monthly-iron-condor',
    from: 'Monthly iron condor',
    to: '45 DTE iron condor · 16Δ, 4-strike wings',
  },
  {
    code: 'official-monthly-iron-butterfly',
    from: 'Monthly iron butterfly',
    to: '45 DTE iron butterfly · ATM, 10-strike wings',
  },
  {
    code: 'official-monthly-bull-put-spread',
    from: 'Monthly bull put spread',
    to: '45 DTE bull put spread · 30Δ, 4 strikes wide',
  },
  {
    code: 'official-monthly-bear-call-spread',
    from: 'Monthly bear call spread',
    to: '45 DTE bear call spread · 30Δ, 4 strikes wide',
  },
  {
    code: 'official-weekly-short-strangle',
    from: 'Weekly short strangle',
    to: 'Weekly short strangle · 1.5% OTM, with rolls',
  },
  {
    code: 'official-weekly-iron-condor',
    from: 'Weekly iron condor',
    to: 'Weekly iron condor · 1.5% OTM, 4-strike wings',
  },
  {
    code: 'official-weekly-iron-butterfly',
    from: 'Weekly iron butterfly',
    to: 'Weekly iron butterfly · ATM, 8-strike wings',
  },
  {
    code: 'official-weekly-straddle-leg-stops',
    from: 'Weekly short straddle, stop on each leg',
    to: 'Weekly short straddle · 30% SL per leg',
  },
  {
    code: 'official-weekly-long-straddle',
    from: 'Weekly long straddle',
    to: 'Weekly long straddle · ATM, exit T−1',
  },
  {
    code: 'official-daily-920-straddle',
    from: '9:20 short straddle',
    to: '9:20 short straddle · 25% SL per leg',
  },
  {
    code: 'official-daily-iron-butterfly',
    from: 'Intraday iron butterfly',
    to: '9:20 iron butterfly · ATM, 6-strike wings',
  },
  {
    code: 'official-daily-920-strangle',
    from: '9:20 short strangle',
    to: '9:20 short strangle · 20Δ, 50% target',
  },
  {
    code: 'official-daily-expiry-strangle',
    from: 'Expiry-day short strangle',
    to: '0 DTE short strangle · 15Δ, 50% SL per leg',
  },
  {
    code: 'official-daily-expiry-long-strangle',
    from: 'Expiry-day long strangle',
    to: '0 DTE long strangle · 10Δ, 13:30 entry',
  },
];
