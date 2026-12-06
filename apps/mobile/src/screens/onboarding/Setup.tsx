// 1.3 Before you start (the risk disclosure) and 1.4 Starting paper capital. Both come from the
// server's onboarding settings, and are saved together in one call, which creates the paper
// account. Starting capital is chosen once and is free (amar, 6 Dec 2026).
import type { OnboardingConfigResponse } from '@optiq/shared';
import { useEffect, useState, type ReactElement } from 'react';
import { useApp } from '../../app/context';
import { formatRupees, parseRupees } from '../../onboarding/money';
import { ErrorText, explain, FlowTop } from './parts';

export function Setup(): ReactElement {
  const { api, reload } = useApp();
  const [config, setConfig] = useState<OnboardingConfigResponse | null>(null);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [step, setStep] = useState<'disclosure' | 'capital'>('disclosure');

  useEffect(() => {
    void api.onboardingConfig().then((res) => {
      if (res.ok) setConfig(res.data);
      else setError(explain(res.error, res.message));
    });
  }, [api]);

  if (!config) {
    return (
      <section className="flow" aria-busy={!error}>
        <FlowTop step="Step 2 of 5" />
        {error ? <ErrorText>{error}</ErrorText> : <p className="muted">Loading…</p>}
      </section>
    );
  }

  if (step === 'disclosure') {
    return (
      <section className="flow" aria-labelledby="disclosure-title">
        <FlowTop step="Step 2 of 5" />
        <div>
          <h1 id="disclosure-title">{config.disclosure.title}</h1>
          <p className="muted">Please read and accept how Optiq works.</p>
        </div>
        <ol className="numbered">
          {config.disclosure.points.map((point, i) => (
            <li key={point}>
              <span className="n">{i + 1}</span>
              <p>{point}</p>
            </li>
          ))}
        </ol>
        <label className="check">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
          />
          I understand this is paper trading for learning, and results are not a guide to real
          returns.
        </label>
        <div className="flow-actions">
          <button
            type="button"
            className="button"
            disabled={!accepted}
            onClick={() => setStep('capital')}
          >
            Accept and continue
          </button>
        </div>
      </section>
    );
  }

  return (
    <Capital
      config={config}
      onBack={() => setStep('disclosure')}
      onSave={async (paise) => {
        const res = await api.completeOnboarding({
          startingCapitalPaise: paise,
          disclosureVersion: config.disclosure.version,
          acceptDisclosure: true,
        });
        if (!res.ok) return explain(res.error, res.message);
        await reload();
        return null;
      }}
    />
  );
}

function Capital({
  config,
  onBack,
  onSave,
}: {
  config: OnboardingConfigResponse;
  onBack: () => void;
  onSave: (paise: number) => Promise<string | null>;
}): ReactElement {
  const { capital } = config;
  const [typed, setTyped] = useState(String(capital.defaultPaise / 100));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const paise = parseRupees(typed);
  const valid =
    paise !== null &&
    paise >= capital.minPaise &&
    paise <= capital.maxPaise &&
    paise % capital.stepPaise === 0;

  async function save(): Promise<void> {
    if (!valid || paise === null) return;
    setBusy(true);
    const problem = await onSave(paise);
    setBusy(false);
    if (problem) setError(problem);
  }

  return (
    <section className="flow" aria-labelledby="capital-title">
      <FlowTop onBack={onBack} step="Step 3 of 5" />
      <div>
        <h1 id="capital-title">Starting paper capital</h1>
        <p className="muted">
          This is virtual money for practice. Choose how much to start with; it's free. Adding more
          later is a purchase in the app.
        </p>
      </div>
      <div>
        <p className="small muted">Common amounts</p>
        <div className="chips">
          {capital.presetsPaise.map((p) => (
            <button
              key={p}
              type="button"
              className="chip"
              aria-pressed={paise === p}
              onClick={() => setTyped(String(p / 100))}
            >
              {formatRupees(p)}
            </button>
          ))}
        </div>
      </div>
      <label className="field">
        Or type an amount in rupees
        <input inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </label>
      <p className={valid ? 'small muted' : 'error'}>
        Choose an amount from {formatRupees(capital.minPaise)} to {formatRupees(capital.maxPaise)},
        in steps of {formatRupees(capital.stepPaise)}.
      </p>
      <ErrorText>{error}</ErrorText>
      <div className="flow-actions">
        <button
          type="button"
          className="button"
          disabled={!valid || busy}
          onClick={() => void save()}
        >
          {busy ? 'Creating…' : `Start with ${paise !== null && valid ? formatRupees(paise) : '…'}`}
        </button>
      </div>
    </section>
  );
}
