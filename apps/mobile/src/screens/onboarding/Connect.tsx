// 1.5 Connect your broker for prices. The token is checked with one read-only call through the
// adapter, kept in this phone's Keystore, and never sent to Optiq: the server gets only the
// source id and the expiry date. The provider's name comes from the adapter (hard rule).
import { dataTokenExpiresOn, TOKEN_HELP } from '@optiq/adapters';
import { useState, type ReactElement } from 'react';
import { useApp } from '../../app/context';
import { connectDataToken } from '../../data/connect';
import { dataSourceFor } from '../../data/source';
import { SECRET } from '../../native/secure';
import { formatRupees } from '../../onboarding/money';
import { ErrorText, FlowTop } from './parts';

export function Connect({ onDone }: { onDone?: () => void }): ReactElement {
  const { api, store, reload } = useApp();
  const [token, setToken] = useState('');
  const [expiry, setExpiry] = useState('');
  const [needExpiry, setNeedExpiry] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ spotPaise: number; expiresOn: string } | null>(null);

  async function check(): Promise<void> {
    setBusy(true);
    setError('');
    const result = await connectDataToken(
      {
        store,
        check: (t) => dataSourceFor(t).checkToken('NIFTY'),
        expiresOn: (t) => dataTokenExpiresOn('primary', t),
        save: api.saveConnection,
      },
      token,
      needExpiry ? expiry : undefined,
    );
    setBusy(false);
    if (result.ok) {
      setToken('');
      setDone(result);
      return;
    }
    if (result.reason === 'need_expiry') setNeedExpiry(true);
    setError(result.message);
  }

  async function finish(): Promise<void> {
    if (onDone) onDone();
    else await reload();
  }

  async function skip(): Promise<void> {
    await store.set(SECRET.connectSkipped, 'yes');
    await finish();
  }

  const { providerName, tokenName } = TOKEN_HELP;
  return (
    <section className="flow" aria-labelledby="connect-title">
      <FlowTop step={onDone ? undefined : 'Step 4 of 5'} />
      <div>
        <h1 id="connect-title">Connect {providerName} for prices</h1>
        <p className="muted">
          Optiq uses your own {providerName} {tokenName} to read prices. It's read-only and can't
          place orders.
        </p>
      </div>
      <div className="card">
        <p className="small">
          <b>How to get your token</b>
        </p>
        <ol className="numbered">
          <li>
            <span className="n">1</span>
            <p>
              Sign in to the {providerName} developer portal and open {tokenName}.
            </p>
          </li>
          <li>
            <span className="n">2</span>
            <p>Generate a token. It's valid for 1 year.</p>
          </li>
          <li>
            <span className="n">3</span>
            <p>Copy it and paste it below.</p>
          </li>
        </ol>
      </div>
      {done ? (
        <p className="ok-note" role="status">
          Token works. Nifty 50 price received: {formatRupees(done.spotPaise)}. It expires on{' '}
          {new Date(`${done.expiresOn}T00:00:00+05:30`).toLocaleDateString('en-IN', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            timeZone: 'Asia/Kolkata',
          })}
          .
        </p>
      ) : (
        <>
          <label className="field">
            {tokenName}
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          {needExpiry ? (
            <label className="field">
              Expiry date
              <input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
            </label>
          ) : null}
        </>
      )}
      <p className="note">Stored only in this phone's secure storage. Never sent to Optiq.</p>
      <ErrorText>{error}</ErrorText>
      <div className="flow-actions">
        {done ? (
          <button type="button" className="button" onClick={() => void finish()}>
            Continue
          </button>
        ) : (
          <>
            <button
              type="button"
              className="button"
              disabled={busy || !token.trim()}
              onClick={() => void check()}
            >
              {busy ? 'Checking…' : 'Check and save'}
            </button>
            <button type="button" className="button link" onClick={() => void skip()}>
              Skip for now
            </button>
          </>
        )}
      </div>
    </section>
  );
}
