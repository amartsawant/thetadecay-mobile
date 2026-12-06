// Turns one or more Phase 0 export files into a short summary of real numbers.
// Usage: pnpm phase0:report path/to/phase0-export-*.json [more files]
import { readFileSync } from 'node:fs';
import { compareBars, runGaps, usage, type CandleRow, type LiveBar } from './phase0-compare';

type Rec = { name: string; at: number; kind: string; result: Record<string, unknown> };

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Give one or more export files.');
  process.exit(1);
}
const records: Rec[] = files.flatMap(
  (f) => (JSON.parse(readFileSync(f, 'utf8')) as { records: Rec[] }).records,
);
const of = (kind: string): Rec[] =>
  records.filter((r) => r.kind === kind).sort((a, b) => a.at - b.at);

for (const s of of('session')) {
  const r = s.result as {
    socket: string;
    messages: number;
    bytes: number;
    reconnects: number;
    snapshots: Parameters<typeof usage>[0];
    bars: Record<string, LiveBar[]>;
    startedAt: number;
  };
  console.log(`\nSession ${s.name} (${r.socket} socket)`);
  console.log(
    `  messages ${r.messages}, feed bytes ${Math.round(r.bytes / 1024)} KB, reconnects ${r.reconnects}`,
  );
  console.log('  usage', usage(r.snapshots));
  const day = new Date(r.startedAt + 330 * 60_000).toISOString().slice(0, 10);
  const probe = of('completeness')
    .filter((p) => (p.result as { today?: string }).today === day)
    .pop();
  const instruments = (
    probe?.result as
      { instruments?: Record<string, { intraday?: { rows?: CandleRow[] } }> } | undefined
  )?.instruments;
  for (const [key, bars] of Object.entries(r.bars)) {
    const rows = instruments?.[key]?.intraday?.rows;
    console.log(
      `  ${key}: ${bars.length} live minutes`,
      rows ? compareBars(bars, rows) : '(no probe that day)',
    );
  }
}

for (const b of of('background').slice(-1)) {
  const runs = (b.result as { runs?: { at: number }[] }).runs ?? [];
  console.log('\nBackground runs', runGaps(runs));
}

for (const kind of ['token', 'contracts', 'candles', 'expired', 'completeness']) {
  const list = of(kind);
  console.log(`\n${kind}: ${list.length} saved result(s)`);
}
