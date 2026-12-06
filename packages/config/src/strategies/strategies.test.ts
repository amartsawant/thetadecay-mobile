import { strategyHorizon, strategyShape, timingLine, validateDefinition } from '@optiq/shared';
import { describe, expect, it } from 'vitest';
import { CONFIG_STRATEGIES } from './index';
import { STRATEGY_LIMITS } from './limits';
import { OFFICIAL_RENAMES, OFFICIAL_STRATEGIES } from './official';
import { TEST_STRATEGY } from './test-strategy';

describe('config strategies', () => {
  it('the test strategy is valid and marked development-only, never official', () => {
    expect(validateDefinition(TEST_STRATEGY.definition, STRATEGY_LIMITS).ok).toBe(true);
    expect(TEST_STRATEGY.status).toBe('test');
    expect(TEST_STRATEGY.availability).toBe('development');
  });

  it('there are fifteen official strategies, each valid and offered to everyone', () => {
    expect(OFFICIAL_STRATEGIES).toHaveLength(15);
    for (const s of OFFICIAL_STRATEGIES) {
      expect(validateDefinition(s.definition, STRATEGY_LIMITS)).toMatchObject({ ok: true });
      expect(s.availability).toBe('everyone');
      expect(s.status).not.toBe('test');
    }
  });

  it('no official strategy is approved without a record of who approved it and when', () => {
    for (const s of OFFICIAL_STRATEGIES) {
      if (s.status === 'approved') {
        expect(s.approval?.by).toBeTruthy();
        expect(s.approval?.on).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      } else {
        expect(s.status).toBe('unapproved');
      }
    }
  });

  it('five each in the Monthly, Weekly and Daily lists, and every one has a payoff shape', () => {
    const count = { monthly: 0, weekly: 0, daily: 0 };
    for (const s of OFFICIAL_STRATEGIES) {
      count[strategyHorizon(s.definition)] += 1;
      expect(strategyShape(s.definition)).not.toBeNull();
    }
    expect(count).toEqual({ monthly: 5, weekly: 5, daily: 5 });
  });

  it('official codes start with official- and are at version 1 in config', () => {
    for (const s of OFFICIAL_STRATEGIES) {
      expect(s.code).toMatch(/^official-[a-z0-9-]+$/);
      expect(s.version).toBe(1);
    }
  });

  it('every code and version pair is unique', () => {
    const ids = CONFIG_STRATEGIES.map((s) => `${s.code}@${s.version}`);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('placeholder limits stay marked unapproved', () => {
    expect(STRATEGY_LIMITS.status).toBe('unapproved');
  });

  it('every official strategy has one rename, from its version 1 name', () => {
    expect(OFFICIAL_RENAMES).toHaveLength(OFFICIAL_STRATEGIES.length);
    for (const s of OFFICIAL_STRATEGIES) {
      const r = OFFICIAL_RENAMES.find((x) => x.code === s.code);
      expect(r?.from).toBe(s.definition.name);
      expect(r?.to.length).toBeLessThanOrEqual(80);
    }
  });

  it('the timing line under each title, in trading terms', () => {
    const line = (code: string) => {
      const found = OFFICIAL_STRATEGIES.find((s) => s.code === code);
      if (!found) throw new Error(`no ${code}`);
      return timingLine(found.definition);
    };
    expect(line('official-45dte-positional')).toBe('Monthly expiry 40–50 DTE · exit 21 DTE');
    expect(line('official-weekly-iron-condor')).toBe('Entry 3–6 DTE · square off on expiry day');
    expect(line('official-weekly-long-straddle')).toBe(
      'Entry 2–4 DTE · out 15:00 the day before expiry',
    );
    expect(line('official-daily-920-straddle')).toBe('Intraday · entry 09:20 · out 15:15');
    expect(line('official-daily-expiry-long-strangle')).toBe(
      'Expiry day only · entry 13:30 · out 15:15',
    );
  });
});
