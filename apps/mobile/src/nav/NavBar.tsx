// The tab navigation. One component: CSS shows it as a bottom bar on phones (under 600dp) and
// as a side rail on tablets and unfolded foldables (600dp and up).
import type { ReactElement } from 'react';
import { TabIcon } from './icons';
import { TABS, type TabId } from './tabs';

export function NavBar({
  current,
  onSelect,
}: {
  current: TabId;
  onSelect: (tab: TabId) => void;
}): ReactElement {
  return (
    <nav className="nav" aria-label="Main">
      {TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          className="nav-item"
          aria-current={t.id === current ? 'page' : undefined}
          onClick={() => onSelect(t.id)}
        >
          <TabIcon tab={t.id} />
          <span>{t.label}</span>
        </button>
      ))}
    </nav>
  );
}
