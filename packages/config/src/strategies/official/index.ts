// The official (ready-made) strategies, version 1: placeholder values until the owner
// approves. These only seed the database (owner decision D1, 29 Nov 2026); a new code here is
// added to an existing database by the seed. Later versions are made and approved in the
// admin panel, so never add a version here. Each one's Monthly, Weekly or Daily tab is worked
// out from its definition (`strategyHorizon` in @optiq/shared), not set here.
import type { ConfigStrategy } from '../test-strategy';
import * as DAILY from './daily';
import * as MONTHLY from './monthly';
import { POSITIONAL_45DTE } from './positional-45dte';
import * as WEEKLY from './weekly';
import { WEEKLY_LONG_STRADDLE } from './weekly-long-straddle';
import { WEEKLY_SHORT_STRANGLE } from './weekly-short-strangle';

export const OFFICIAL_STRATEGIES: readonly ConfigStrategy[] = [
  POSITIONAL_45DTE,
  WEEKLY_SHORT_STRANGLE,
  WEEKLY_LONG_STRADDLE,
  ...Object.values(MONTHLY),
  ...Object.values(WEEKLY),
  ...Object.values(DAILY),
];
export { OFFICIAL_RENAMES, type OfficialRename } from './titles';
