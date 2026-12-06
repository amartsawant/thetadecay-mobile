// The app shell: the current tab's screen beside or above the tab navigation. The tab lives in
// the location hash so a reload or a resume keeps the user where they were.
import { App as NativeApp } from '@capacitor/app';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { NavBar } from './nav/NavBar';
import { backAction, hashFor, tabFromHash, type TabId } from './nav/tabs';
import { SCREENS } from './screens/screens';

/** `account` is the Account tab's screen, which needs the signed-in services. */
export function App({ account }: { account?: ReactNode }): ReactElement {
  const [tab, setTab] = useState<TabId>(() => tabFromHash(window.location.hash));

  useEffect(() => {
    const onHash = (): void => setTab(tabFromHash(window.location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const handle = NativeApp.addListener('backButton', () => {
      const action = backAction(tabFromHash(window.location.hash));
      if (action.kind === 'exit') void NativeApp.exitApp();
      else window.location.hash = hashFor(action.tab);
    });
    return () => {
      void handle.then((h) => h.remove());
    };
  }, []);

  const Screen = SCREENS[tab];
  return (
    <div className="shell">
      <main className="content">{tab === 'account' && account ? account : <Screen />}</main>
      <NavBar current={tab} onSelect={(t) => (window.location.hash = hashFor(t))} />
    </div>
  );
}
