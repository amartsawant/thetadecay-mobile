// Onboarding settings: starting capital choices and the risk disclosure text.
// Both are PLACEHOLDERS marked `unapproved` until the owner signs them off. Money is in paise.

const RUPEE = 100;
const LAKH = 100_000 * RUPEE;

export const STARTING_CAPITAL = {
  status: 'unapproved',
  minPaise: 1 * LAKH,
  maxPaise: 50 * LAKH,
  defaultPaise: 5 * LAKH,
  presetsPaise: [1 * LAKH, 5 * LAKH, 10 * LAKH, 25 * LAKH, 50 * LAKH],
  /** Capital must be a whole number of rupees in steps of ₹1,000. */
  stepPaise: 1_000 * RUPEE,
} as const;

export type CapitalCheck = { ok: true } | { ok: false; reason: 'out_of_range' | 'bad_step' };

export function checkStartingCapital(paise: number): CapitalCheck {
  if (!Number.isSafeInteger(paise)) return { ok: false, reason: 'bad_step' };
  if (paise < STARTING_CAPITAL.minPaise || paise > STARTING_CAPITAL.maxPaise) {
    return { ok: false, reason: 'out_of_range' };
  }
  if (paise % STARTING_CAPITAL.stepPaise !== 0) return { ok: false, reason: 'bad_step' };
  return { ok: true };
}

/**
 * The risk disclosure a user accepts before their paper account is created. The version is
 * stored with each acceptance; change the version whenever the wording changes.
 */
export const RISK_DISCLOSURE = {
  version: '2026-11-28-draft-1',
  status: 'unapproved',
  title: 'Before you start',
  points: [
    'Optiq is for practice and learning. Every trade here is a paper trade with virtual money. No real orders are ever placed.',
    'Options trading carries a high risk of loss. Results on Optiq, including backtests, do not predict what would happen with real money.',
    'Paper fills, charges and margin are estimates. Real markets can fill at worse prices or not at all.',
    'Optiq does not give investment advice or recommendations.',
  ],
} as const;
