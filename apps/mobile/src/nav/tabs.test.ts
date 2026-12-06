import { describe, expect, it } from 'vitest';
import { backAction, hashFor, tabFromHash, TABS, widthClass } from './tabs';

describe('tabs', () => {
  it('has the five tabs of the screen designs, in order', () => {
    expect(TABS.map((t) => t.label)).toEqual([
      'Home',
      'Strategies',
      'Community',
      'Inbox',
      'Account',
    ]);
  });

  it('reads the tab from the hash and falls back to Home', () => {
    expect(tabFromHash('#/inbox')).toBe('inbox');
    expect(tabFromHash('#/inbox/123')).toBe('inbox');
    expect(tabFromHash('#/nowhere')).toBe('home');
    expect(tabFromHash('')).toBe('home');
    expect(tabFromHash(hashFor('account'))).toBe('account');
  });

  it('sends back to Home first, then out of the app', () => {
    expect(backAction('community')).toEqual({ kind: 'go', tab: 'home' });
    expect(backAction('home')).toEqual({ kind: 'exit' });
  });

  it('uses the Android window size classes', () => {
    expect([599, 600, 839, 840, 1199, 1200].map(widthClass)).toEqual([
      'compact',
      'medium',
      'medium',
      'expanded',
      'expanded',
      'large',
    ]);
  });
});
