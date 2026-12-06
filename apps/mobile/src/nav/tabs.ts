// The app's five top-level tabs, in bar order (screen designs, 2.1 to 5.4).
export const TABS = [
  { id: 'home', label: 'Home' },
  { id: 'strategies', label: 'Strategies' },
  { id: 'community', label: 'Community' },
  { id: 'inbox', label: 'Inbox' },
  { id: 'account', label: 'Account' },
] as const;

export type TabId = (typeof TABS)[number]['id'];

export const HOME: TabId = 'home';

const ids = new Set<string>(TABS.map((t) => t.id));

/** The tab a location hash names (`#/strategies`), or Home for anything else. */
export function tabFromHash(hash: string): TabId {
  const id = hash.replace(/^#\/?/, '').split('/')[0] ?? '';
  return ids.has(id) ? (id as TabId) : HOME;
}

export const hashFor = (tab: TabId): string => `#/${tab}`;

/** What Android's back button does: go to Home from any other tab, leave the app from Home. */
export function backAction(current: TabId): { kind: 'go'; tab: TabId } | { kind: 'exit' } {
  return current === HOME ? { kind: 'exit' } : { kind: 'go', tab: HOME };
}

/** Width classes from the design doc: a bottom bar under 600dp, a side rail from 600dp. */
export type WidthClass = 'compact' | 'medium' | 'expanded' | 'large';

export function widthClass(widthDp: number): WidthClass {
  if (widthDp < 600) return 'compact';
  if (widthDp < 840) return 'medium';
  if (widthDp < 1200) return 'expanded';
  return 'large';
}
