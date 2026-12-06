// What each tab shows. Every tab is an empty state in Phase 1; later phases replace them.
import type { ReactElement } from 'react';
import type { TabId } from '../nav/tabs';
import { Placeholder } from './Placeholder';

export const SCREENS: Record<TabId, () => ReactElement> = {
  home: () => (
    <Placeholder
      title="Home"
      coming="Your paper account and running strategies. Paper trading only: Optiq never places real orders."
      phase={6}
    />
  ),
  strategies: () => (
    <Placeholder
      title="Strategies"
      coming="Ready-made strategies, the ones you build, and the ones you have deployed."
      phase={6}
    />
  ),
  community: () => (
    <Placeholder
      title="Community"
      coming="Strategy rules shared by other users. Nobody's prices or results are shown."
      phase={8}
    />
  ),
  inbox: () => <Placeholder title="Inbox" coming="Strategy alerts and reminders." phase={7} />,
  account: () => (
    <Placeholder
      title="Account"
      coming="Your profile, your data connection, paper capital and settings."
      phase={2}
    />
  ),
};
