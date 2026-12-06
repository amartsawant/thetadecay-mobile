// The signed-out part of the app: Welcome, How it works, Create account, Confirm your email,
// Sign in and Forgot password. Signing in hands over to the next step (Root.tsx).
import { useState, type ReactElement } from 'react';
import { HowItWorks, Welcome } from './Welcome';
import { CheckEmail, SignUp } from './SignUp';
import { ForgotPassword, SignIn } from './SignIn';

type View =
  | { kind: 'welcome' }
  | { kind: 'how' }
  | { kind: 'signup' }
  | { kind: 'check'; email: string }
  | { kind: 'signin' }
  | { kind: 'forgot'; email: string };

export function SignedOut(): ReactElement {
  const [view, setView] = useState<View>({ kind: 'welcome' });
  const go = (v: View) => () => setView(v);
  switch (view.kind) {
    case 'how':
      return <HowItWorks onBack={go({ kind: 'welcome' })} />;
    case 'signup':
      return (
        <SignUp
          onBack={go({ kind: 'welcome' })}
          onSent={(email) => setView({ kind: 'check', email })}
        />
      );
    case 'check':
      return <CheckEmail email={view.email} onSignIn={go({ kind: 'signin' })} />;
    case 'signin':
      return (
        <SignIn
          onBack={go({ kind: 'welcome' })}
          onForgot={(email) => setView({ kind: 'forgot', email })}
        />
      );
    case 'forgot':
      return <ForgotPassword initialEmail={view.email} onBack={go({ kind: 'signin' })} />;
    default:
      return (
        <Welcome
          onCreate={go({ kind: 'signup' })}
          onSignIn={go({ kind: 'signin' })}
          onHow={go({ kind: 'how' })}
        />
      );
  }
}
