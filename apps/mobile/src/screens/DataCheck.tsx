// Data check (testing): runs the adapter contract checks against the real provider on this
// phone, and a session monitor for the Phase 3 gate (a full market session with no gaps and
// data use within the Phase 0 numbers). Reached from Account. Shows only this user's data.
import { checkSource, spotKey, type ContractCheck, type IndexCode } from '@optiq/adapters';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { useApp } from '../app/context';
import { buildChain } from '../market/chain';
import { createLog, mb, reportText, startMonitor, type Monitor } from '../market/monitor';
import { openMarket, type Market } from '../market/service';
import { feedStatus, STATUS_TEXT } from '../market/status';
import { istTime } from '@optiq/shared';
import { ErrorText, FlowTop } from './onboarding/parts';
import { ChainTable } from './parts/ChainTable';

const LIVE_WAIT_MS = 10_000;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function DataCheck({ onBack }: { onBack: () => void }): ReactElement {
  const { store } = useApp();
  const log = useRef(createLog()).current;
  const [market, setMarket] = useState<Market | null | undefined>(undefined);
  const [index, setIndex] = useState<IndexCode>('NIFTY');
  const [checks, setChecks] = useState<ContractCheck[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [monitor, setMonitor] = useState<Monitor | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [, setTick] = useState(0);

  useEffect(() => {
    let m: Market | null = null;
    void openMarket(store, {
      onCandle: () => undefined,
      onMissing: (key, at) => log.note(`No candle yet for ${key} at ${istTime(at)}`),
      onError: (key, message) => log.note(`Candles for ${key}: ${message}`),
    }).then((opened) => {
      m = opened;
      setMarket(opened);
    });
    const id = setInterval(() => setTick((t) => t + 1), 1_000);
    return () => {
      clearInterval(id);
      m?.close();
    };
  }, [store, log]);

  if (market === undefined) return <p className="muted">Loading…</p>;
  if (market === null) {
    return (
      <section className="flow">
        <FlowTop onBack={onBack} />
        <h1>Data check</h1>
        <p>Connect your price data token first (Account, Price data).</p>
      </section>
    );
  }
  const m = market;

  async function runChecks(): Promise<void> {
    setBusy(true);
    setError('');
    try {
      setChecks(
        await checkSource(m.source, { index, now: Date.now(), liveWaitMs: LIVE_WAIT_MS, sleep }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The checks could not run.');
    }
    setBusy(false);
  }

  async function toggleMonitor(): Promise<void> {
    if (monitor) {
      monitor.stop();
      log.note('Monitor stopped');
      setMonitor(null);
      return;
    }
    setBusy(true);
    setError('');
    try {
      setMonitor(await startMonitor(m, index, Date.now(), log));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The monitor could not start.');
    }
    setBusy(false);
  }

  async function copyReport(): Promise<void> {
    if (!monitor) return;
    try {
      await navigator.clipboard.writeText(reportText(m, monitor, Date.now()));
      setNote('Report copied.');
    } catch {
      setNote('Could not copy. Take a screenshot instead.');
    }
  }

  const now = Date.now();
  const f = m.feed.stats();
  const c = m.candles.stats();
  const spot = m.feed.quote(spotKey(index));
  const status = feedStatus(spot, f, now);
  const chain =
    monitor?.expiry && spot
      ? buildChain({
          contracts: monitor.contracts,
          expiry: monitor.expiry,
          spotPaise: spot.pricePaise,
          quotes: m.feed.quotes(),
          now,
        })
      : null;

  return (
    <section className="screen" aria-labelledby="check-title">
      <FlowTop onBack={onBack} />
      <h1 id="check-title">Data check</h1>
      {m.demo ? (
        <p className="note" role="note">
          <b>Demo data.</b> These prices are made up so the app can be tried without a token.
        </p>
      ) : null}
      <div className="segmented" role="group" aria-label="Index">
        {(['NIFTY', 'BANKNIFTY'] as const).map((i) => (
          <button
            key={i}
            type="button"
            className={i === index ? 'on' : ''}
            disabled={!!monitor}
            onClick={() => setIndex(i)}
          >
            {i === 'NIFTY' ? 'Nifty' : 'Bank Nifty'}
          </button>
        ))}
      </div>
      <ErrorText>{error}</ErrorText>

      <div className="card fields">
        <p>
          <b>Checks</b>
        </p>
        <p className="small muted">
          Token, contracts, prices, candles and {LIVE_WAIT_MS / 1000}s of live prices.
        </p>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void runChecks()}
        >
          {busy && !monitor ? 'Checking…' : 'Run checks'}
        </button>
        {checks ? (
          <ul className="checks">
            {checks.map((ch) => (
              <li key={ch.name} className={ch.ok ? 'ok' : 'bad'}>
                <b>
                  {ch.ok ? '✓' : '✗'} {ch.name}
                </b>
                <br />
                <span className="small muted">{ch.detail}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="card fields" style={{ marginTop: 16 }}>
        <p>
          <b>Session monitor</b>
        </p>
        <p className="small muted">
          Leave this open through a market session (9:15 AM to 3:30 PM) with the screen on.
        </p>
        <button
          type="button"
          className="button secondary"
          disabled={busy}
          onClick={() => void toggleMonitor()}
        >
          {monitor ? 'Stop' : 'Start'}
        </button>
        {monitor ? (
          <>
            <p className="small">
              <b>{STATUS_TEXT[status]}</b>
              {spot
                ? ` · ${index} ₹${(spot.pricePaise / 100).toFixed(2)} at ${istTime(spot.exchangeTs)}`
                : ''}
            </p>
            <p className="small">
              Live: {f.ticks} prices, {mb(f.bytes)}, {f.reconnects} reconnects, {f.outages.length}{' '}
              outages
              <br />
              Candles: {c.candles} received, {c.missing} missing, {c.errors} errors
              {c.lastDelayMs !== null ? `, last after ${(c.lastDelayMs / 1000).toFixed(1)}s` : ''}
            </p>
            {chain ? <ChainTable chain={chain} /> : null}
            <button type="button" className="button link" onClick={() => void copyReport()}>
              Copy report
            </button>
            {note ? <p className="small">{note}</p> : null}
            <ul className="log small muted">
              {monitor.log
                .slice(-8)
                .reverse()
                .map((l, i) => (
                  <li key={`${l.at}-${i}`}>
                    {istTime(l.at)} {l.text}
                  </li>
                ))}
            </ul>
          </>
        ) : null}
      </div>
    </section>
  );
}
