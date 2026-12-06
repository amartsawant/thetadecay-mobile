// Small pieces shared by the sign-up screens: the top row with back and step, and errors.
import type { ReactElement, ReactNode } from 'react';
import { DEMO } from '../../app/config';

export function FlowTop({
  onBack,
  step,
  title,
}: {
  onBack?: () => void;
  step?: string;
  title?: string;
}): ReactElement {
  return (
    <div className="flow-top">
      {onBack ? (
        <button type="button" className="icon-button" aria-label="Back" onClick={onBack}>
          <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2" />
          </svg>
        </button>
      ) : null}
      {title ? <b>{title}</b> : null}
      {step ? <span className="step">{step}</span> : null}
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }): ReactElement | null {
  if (!children) return null;
  return (
    <p className="error" role="alert">
      {children}
    </p>
  );
}

/** Words for the server's error codes, so the user never sees a code. */
export function explain(error: string, message?: string): string {
  switch (error) {
    case 'offline':
      return "Can't reach Optiq. Check your internet and try again.";
    case 'rate_limited':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'invalid_email_or_password':
      return 'That email and password do not match.';
    case 'email_not_verified':
      return 'Please confirm your email first. We have sent you a new link.';
    case 'user_already_exists':
    case 'user_already_exists_use_another_email':
      return 'An account with this email already exists. Sign in instead.';
    case 'invalid_input':
      return message ?? 'Please check the details and try again.';
    default:
      return message ?? 'Something went wrong. Please try again.';
  }
}

/** Shown while the app runs without a server, so nobody mistakes it for a real account. */
export function DemoBanner(): ReactElement | null {
  if (!DEMO) return null;
  return (
    <p className="note" role="note">
      <b>Demo mode.</b> Any email and password works. Your account stays on this phone only.
    </p>
  );
}
