// 1.2 Create your account, then "check your email" until the address is confirmed.
import { useState, type FormEvent, type ReactElement } from 'react';
import { DEMO } from '../../app/config';
import { useApp } from '../../app/context';
import { ErrorText, explain, FlowTop } from './parts';

export function SignUp({
  onBack,
  onSent,
}: {
  onBack: () => void;
  onSent: (email: string) => void;
}): ReactElement {
  const { api, reload } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (password.length < 10) {
      setError('Use a password of at least 10 characters.');
      return;
    }
    setBusy(true);
    setError('');
    if (DEMO) {
      // Demo mode has no email to confirm: sign straight in.
      const res = await api.signIn({ email: email.trim(), password });
      if (res.ok) await reload();
      else setError(explain(res.error, res.message));
      setBusy(false);
      return;
    }
    const res = await api.signUp({ name: name.trim(), email: email.trim(), password });
    setBusy(false);
    if (res.ok) onSent(email.trim());
    else setError(explain(res.error, res.message));
  }

  return (
    <form className="flow" onSubmit={(e) => void submit(e)} aria-labelledby="signup-title">
      <FlowTop onBack={onBack} step="Step 1 of 5" />
      <div>
        <h1 id="signup-title">Create your account</h1>
        <p className="muted">Your strategies and paper ledger are saved to your Optiq account.</p>
      </div>
      <div className="fields">
        <label className="field">
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
            required
            maxLength={80}
          />
        </label>
        <label className="field">
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
          />
        </label>
        <label className="field">
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            placeholder="At least 10 characters"
            minLength={10}
            maxLength={128}
            required
          />
        </label>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flow-actions">
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'Creating…' : 'Continue'}
        </button>
      </div>
    </form>
  );
}

export function CheckEmail({
  email,
  onSignIn,
}: {
  email: string;
  onSignIn: () => void;
}): ReactElement {
  const { api } = useApp();
  const [note, setNote] = useState('');

  async function resend(): Promise<void> {
    const res = await api.resendVerification(email);
    setNote(res.ok ? 'Sent. Check your inbox and spam folder.' : explain(res.error, res.message));
  }

  return (
    <section className="flow" aria-labelledby="check-title">
      <FlowTop />
      <h1 id="check-title">Confirm your email</h1>
      <p>
        We sent a link to <b>{email}</b>. Open it to confirm your address, then come back and sign
        in.
      </p>
      <p className="muted small">The link works for one hour.</p>
      {note ? <p className="note">{note}</p> : null}
      <div className="flow-actions">
        <button type="button" className="button" onClick={onSignIn}>
          I've confirmed it, sign in
        </button>
        <button type="button" className="button link" onClick={() => void resend()}>
          Send the link again
        </button>
      </div>
    </section>
  );
}
