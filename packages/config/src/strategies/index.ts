import { OFFICIAL_STRATEGIES } from './official';
import { TEST_STRATEGY, type ConfigStrategy } from './test-strategy';

export * from './limits';
export * from './test-strategy';
export { OFFICIAL_STRATEGIES, OFFICIAL_RENAMES, type OfficialRename } from './official';

/** Every strategy defined in config, loaded into the database by `pnpm db:seed`. */
export const CONFIG_STRATEGIES: readonly ConfigStrategy[] = [...OFFICIAL_STRATEGIES, TEST_STRATEGY];
