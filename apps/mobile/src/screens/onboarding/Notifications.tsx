// 1.6 Notifications: asked after onboarding, not at first launch (design doc). Here the app
// only asks Android for permission; which reminders exist, and when, arrive with Phase 7.
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import type { ReactElement } from 'react';
import { useApp } from '../../app/context';
import { SECRET } from '../../native/secure';
import { FlowTop } from './parts';

export function Notifications(): ReactElement {
  const { store, reload } = useApp();

  async function finish(allow: boolean): Promise<void> {
    if (allow && Capacitor.isNativePlatform()) {
      try {
        await LocalNotifications.requestPermissions();
      } catch {
        // A refusal or an old Android version is fine: the app works without notifications.
      }
    }
    await store.set(SECRET.notificationsAsked, 'yes');
    await reload();
  }

  return (
    <section className="flow" aria-labelledby="notify-title">
      <FlowTop step="Step 5 of 5" />
      <div>
        <h1 id="notify-title">Get reminders to open Optiq</h1>
        <p className="muted">
          Strategies run while the app is open. A short reminder helps them keep up, for example
          when an entry is due or a strategy is about to pause.
        </p>
      </div>
      <p className="note">
        Notifications show the strategy name only, never prices or P&amp;L. You can change them any
        time in Account.
      </p>
      <div className="flow-actions">
        <button type="button" className="button" onClick={() => void finish(true)}>
          Allow notifications
        </button>
        <button type="button" className="button link" onClick={() => void finish(false)}>
          Not now
        </button>
      </div>
    </section>
  );
}
