// Starts the app: builds the server client, loads the account and shows the right step:
// signed out, the first-run steps, or the tabs. Every change (sign-in, onboarding, connect,
// sign-out, delete) calls reload(), which asks the server again.
import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { createApi } from '../api/client';
import { createDemoHttp } from '../api/demo';
import { App } from '../App';
import { deviceInfo } from '../native/device';
import { http } from '../native/http';
import { SECRET, secrets } from '../native/secure';
import { stageFor, type Stage } from '../onboarding/stage';
import { Account } from '../screens/Account';
import { Connect } from '../screens/onboarding/Connect';
import { Notifications } from '../screens/onboarding/Notifications';
import { SignedOut } from '../screens/onboarding/Onboarding';
import { explain } from '../screens/onboarding/parts';
import { Setup } from '../screens/onboarding/Setup';
import { API_URL, DEMO } from './config';
import { AppContext, type AppServices } from './context';

type State =
  { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; stage: Stage };

export function Root(): ReactElement {
  const api = useMemo(
    () =>
      createApi({
        baseUrl: DEMO ? 'https://demo.invalid' : API_URL,
        http: DEMO ? createDemoHttp(secrets) : http,
        store: secrets,
        device: () => deviceInfo(secrets),
      }),
    [],
  );
  const [state, setState] = useState<State>({ kind: 'loading' });

  const reload = useCallback(async () => {
    try {
      await load();
    } catch (e) {
      // Never stay on "Loading…": show what failed, with a way to try again.
      console.error('[optiq] start-up failed', e);
      const detail = e instanceof Error ? `: ${e.message.slice(0, 120)}` : '';
      setState({ kind: 'error', message: `The app could not start${detail}.` });
    }

    async function load(): Promise<void> {
      if (!(await api.hasSession())) {
        setState({ kind: 'ready', stage: 'welcome' });
        return;
      }
      const me = await api.me();
      if (!me.ok) {
        if (me.status === 401) setState({ kind: 'ready', stage: 'welcome' });
        else setState({ kind: 'error', message: explain(me.error, me.message) });
        return;
      }
      const conn = me.data.onboarded ? await api.connection() : null;
      setState({
        kind: 'ready',
        stage: stageFor({
          signedIn: true,
          onboarded: me.data.onboarded,
          connected: conn?.ok === true && conn.data.connection !== null,
          connectSkipped: (await secrets.get(SECRET.connectSkipped)) === 'yes',
          notificationsAsked: (await secrets.get(SECRET.notificationsAsked)) === 'yes',
        }),
      });
    }
  }, [api]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const services: AppServices = useMemo(() => ({ api, store: secrets, reload }), [api, reload]);

  return (
    <AppContext.Provider value={services}>
      <View state={state} retry={() => void reload()} />
    </AppContext.Provider>
  );
}

function View({ state, retry }: { state: State; retry: () => void }): ReactElement {
  if (state.kind === 'loading') {
    return (
      <div className="flow" aria-busy="true">
        <p className="muted">Loading…</p>
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="flow">
        <p className="error" role="alert">
          {state.message}
        </p>
        <div className="flow-actions">
          <button type="button" className="button" onClick={retry}>
            Try again
          </button>
        </div>
      </div>
    );
  }
  switch (state.stage) {
    case 'welcome':
      return <SignedOut />;
    case 'disclosure':
      return <Setup />;
    case 'connect':
      return <Connect />;
    case 'notifications':
      return <Notifications />;
    default:
      return <App account={<Account />} />;
  }
}
