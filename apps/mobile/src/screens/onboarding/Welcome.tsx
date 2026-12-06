// 1.1 Welcome and 1.7 How Optiq works. Paper trading only, said up front.
import type { ReactElement } from 'react';
import { DemoBanner, FlowTop } from './parts';

export function Welcome({
  onCreate,
  onSignIn,
  onHow,
}: {
  onCreate: () => void;
  onSignIn: () => void;
  onHow: () => void;
}): ReactElement {
  return (
    <section className="flow" aria-labelledby="welcome-title">
      <div className="brand">Optiq</div>
      <DemoBanner />
      <div>
        <span className="pill">Paper trading only</span>
        <h1 id="welcome-title" className="hero-title">
          Practise option strategies without risking money
        </h1>
        <p className="muted">
          Run rule-based Nifty strategies on your phone with paper money. Optiq never places real
          orders.
        </p>
      </div>
      <ul className="numbered">
        <li>
          <span className="n">1</span>
          <p>
            <b>Prices from your own broker.</b> Connect your broker account. Prices stay on your
            phone.
          </p>
        </li>
        <li>
          <span className="n">2</span>
          <p>
            <b>Catches up when you return.</b> Closed the app? Optiq replays the minutes you missed.
          </p>
        </li>
      </ul>
      <div className="flow-actions">
        <button type="button" className="button" onClick={onCreate}>
          Create account
        </button>
        <button type="button" className="button secondary" onClick={onSignIn}>
          I already have an account
        </button>
        <button type="button" className="button link" onClick={onHow}>
          How Optiq works
        </button>
      </div>
    </section>
  );
}

const HOW = [
  [
    'Pick or build a strategy',
    'Start from a ready-made one or build your own from menus: legs, entry, adjustment rules, exits.',
  ],
  [
    'Deploy it with paper money',
    'Choose lots and how adjustments work: ask me first, automatic, or alert only.',
  ],
  [
    'It runs on your phone',
    'While the app is open it reads prices from your broker account each minute and follows the rules. Every step goes in the journal.',
  ],
  [
    'Away? It catches up',
    'When you return, it replays the missed minutes with real 1-minute prices, for up to 5 trading days. After that it pauses and asks you.',
  ],
  [
    'Your records are safe',
    'Trades, journal and ledger are saved to your Optiq account straight away.',
  ],
] as const;

export function HowItWorks({ onBack }: { onBack: () => void }): ReactElement {
  return (
    <section className="flow" aria-labelledby="how-title">
      <FlowTop onBack={onBack} />
      <h1 id="how-title">How Optiq works</h1>
      <ol className="numbered">
        {HOW.map(([title, text], i) => (
          <li key={title}>
            <span className="n">{i + 1}</span>
            <p>
              <b>{title}.</b> {text}
            </p>
          </li>
        ))}
      </ol>
      <p className="note">
        Optiq never places real orders. Your broker token and prices stay on your phone.
      </p>
    </section>
  );
}
