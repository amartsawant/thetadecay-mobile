// Sign in with email and password, and "forgot password" (the reset link opens in a browser).
import { useState, type FormEvent, type ReactElement } from 'react';
import { useApp } from '../../app/context';
import { DemoBanner, ErrorText, explain, FlowTop } from './parts';

export function SignIn({
  onBack,
  onForgot,
}: {
  onBack: () => void;
  onForgot: (email: string) => void;
}): ReactElement {
  const { api, reload } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await api.signIn({ email: email.trim(), password });
    if (res.ok) {
      await reload();
      return;
    }
    setBusy(false);
    setError(explain(res.error, res.message));
  }

  return (
    <form className="flow" onSubmit={(e) => void submit(e)} aria-labelledby="signin-title">
      <FlowTop onBack={onBack} />
      <h1 id="signin-title">Sign in</h1>
      <DemoBanner />
      <div className="fields">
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
            autoComplete="current-password"
            required
          />
        </label>
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flow-actions">
        <button type="submit" className="button" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
        <button type="button" className="button link" onClick={() => onForgot(email.trim())}>
          Forgot password?
        </button>
      </div>
    </form>
  );
}

export function ForgotPassword({
  initialEmail,
  onBack,
}: {
  initialEmail: string;
  onBack: () => void;
}): ReactElement {
  const { api } = useApp();
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: FormEvent): Promise<void> {
    e.preventDefault();
    const res = await api.forgotPassword(email.trim());
    if (res.ok) setSent(true);
    else setError(explain(res.error, res.message));
  }

  return (
    <form className="flow" onSubmit={(e) => void submit(e)} aria-labelledby="forgot-title">
      <FlowTop onBack={onBack} />
      <h1 id="forgot-title">Reset your password</h1>
      {sent ? (
        <p className="ok-note">
          If an account uses {email.trim()}, we have sent it a link. Open it to choose a new
          password, then sign in here.
        </p>
      ) : (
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
      )}
      <ErrorText>{error}</ErrorText>
      <div className="flow-actions">
        {sent ? (
          <button type="button" className="button" onClick={onBack}>
            Back to sign in
          </button>
        ) : (
          <button type="submit" className="button">
            Send reset link
          </button>
        )}
      </div>
    </form>
  );
}
