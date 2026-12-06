// The strategies a run can be started from. Phase 4: the ready-made ones in @optiq/config,
// named `code@version`; builder strategies join in Phase 6. A run copies the definition, so a
// later version never changes a running strategy. Official strategies stay `unapproved` until
// amar signs them off; development-only ones are refused in production.
import { CONFIG_STRATEGIES, type ConfigStrategy } from '@optiq/config';

export const definitionIdOf = (s: Pick<ConfigStrategy, 'code' | 'version'>): string =>
  `${s.code}@${s.version}`;

export function findStrategy(id: string, allowDevelopment: boolean): ConfigStrategy | undefined {
  const s = CONFIG_STRATEGIES.find((c) => definitionIdOf(c) === id);
  if (!s) return undefined;
  if (s.availability === 'development' && !allowDevelopment) return undefined;
  return s;
}
