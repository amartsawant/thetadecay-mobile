// The Account tab for Phase 2: who is signed in, the paper account, the data connection, sign
// out and delete account. Deleting erases every row on the server and wipes this phone's
// secure storage, the data token included. The rest of Account arrives in Phase 8.
import type { DataConnectionResponse, MeResponse } from '@optiq/shared';
import { useEffect, useState, type ReactElement } from 'react';
import { useApp } from '../app/context';
import { wipeSecrets } from '../native/device';
import { SECRET } from '../native/secure';
import { formatRupees } from '../onboarding/money';
import { runStatusText } from '../run/status-text';
import { DataCheck } from './DataCheck';
import { Connect } from './onboarding/Connect';
import { DemoBanner, ErrorText, explain } from './onboarding/parts';

export function Account(): ReactElement {
  const { api, store, reload, runStatus, runHere } = useApp();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [conn, setConn] = useState<DataConnectionResponse['connection']>(null);
  const [view, setView] = useState<'main' | 'connect' | 'delete' | 'check'>('main');
  const [error, setError] = useState('');

  async function load(): Promise<void> {
    const [m, c] = await Promise.all([api.me(), api.connection()]);
    if (m.ok) setMe(m.data);
    else setError(explain(m.error, m.message));
    if (c.ok) setConn(c.data.connection);
  }
  useEffect(() => {
    void load();
  }, []);

  async function signOut(): Promise<void> {
    await api.signOut();
    await wipeSecrets(store);
    await reload();
  }

  async function disconnect(): Promise<void> {
    await store.remove(SECRET.dataToken);
    await api.removeConnection();
    await load();
  }

  if (view === 'connect') {
    return <Connect onDone={() => void load().then(() => setView('main'))} />;
  }
  if (view === 'delete') return <DeleteAccount onCancel={() => setView('main')} />;
  if (view === 'check') return <DataCheck onBack={() => setView('main')} />;

  return (
    <section className="screen" aria-labelledby="account-title">
      <h1 id="account-title">Account</h1>
      <DemoBanner />
      <ErrorText>{error}</ErrorText>
      {me ? (
        <div className="card fields">
          <p>
            <b>{me.user.name}</b>
            <br />
            <span className="muted">{me.user.email}</span>
          </p>
          <p className="small">
            Plan: {me.plan.code === 'pro' ? 'Pro' : 'Free'}
            {me.paperAccount
              ? ` · Paper capital ${formatRupees(me.paperAccount.capitalPaise)}`
              : ''}
          </p>
        </div>
      ) : null}
      <div className="card fields" style={{ marginTop: 16 }}>
        <p>
          <b>Price data</b>
        </p>
        {conn ? (
          <p className="small">Connected. The token expires on {conn.expiresOn}.</p>
        ) : (
          <p className="small muted">Not connected. Strategies need it to run.</p>
        )}
        <button type="button" className="button secondary" onClick={() => setView('connect')}>
          {conn ? 'Replace token' : 'Connect'}
        </button>
        {conn ? (
          <button type="button" className="button link" onClick={() => void disconnect()}>
            Disconnect and remove the token from this phone
          </button>
        ) : null}
      </div>
      <div className="card fields" style={{ marginTop: 16 }}>
        <p>
          <b>Strategies</b>
        </p>
        <p className="small">{runStatusText(runStatus)}</p>
        {runStatus.kind === 'other_phone' ? (
          <button type="button" className="button secondary" onClick={runHere}>
            Run them on this phone instead
          </button>
        ) : null}
      </div>
      <div className="flow-actions" style={{ marginTop: 24 }}>
        <button type="button" className="button secondary" onClick={() => void signOut()}>
          Sign out
        </button>
        <button type="button" className="button danger" onClick={() => setView('delete')}>
          Delete account
        </button>
      </div>
      <p className="small" style={{ marginTop: 24 }}>
        <button type="button" className="button link" onClick={() => setView('check')}>
          Data check (testing)
        </button>
      </p>
    </section>
  );
}

function DeleteAccount({ onCancel }: { onCancel: () => void }): ReactElement {
  const { api, store, reload } = useApp();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function remove(): Promise<void> {
    setBusy(true);
    const res = await api.deleteAccount({ confirm: 'DELETE', ...(password ? { password } : {}) });
    if (res.ok) {
      await api.forget();
      await wipeSecrets(store);
      await reload();
      return;
    }
    setBusy(false);
    setError(explain(res.error, res.message));
  }

  return (
    <section className="screen fields" aria-labelledby="delete-title">
      <h1 id="delete-title">Delete your account</h1>
      <p>
        This deletes your account and all of its data from Optiq: paper account, ledger, strategies
        and history. It also removes your broker token from this phone. It can't be undone.
      </p>
      <label className="field">
        Password
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />
      </label>
      <label className="field">
        Type DELETE to confirm
        <input
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoCapitalize="characters"
        />
      </label>
      <ErrorText>{error}</ErrorText>
      <div className="flow-actions">
        <button
          type="button"
          className="button danger"
          disabled={confirm !== 'DELETE' || busy}
          onClick={() => void remove()}
        >
          Delete everything
        </button>
        <button type="button" className="button secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </section>
  );
}
