// Repo-wide guards for the hard rules in CLAUDE.md that a simple text scan can enforce.
// Carried over from the web app, plus mobile rules: the data token stays in the keystore.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
// 'assets' is the built web bundle copied into the Android project.
const SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'docs',
  'coverage',
  'tests',
  'build',
  '.gradle',
  'assets',
]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js|mjs|java|kt)$/.test(name) ? [full] : [];
  });
}

const files = sourceFiles(root).map((f) => ({
  rel: path.relative(root, f),
  text: readFileSync(f, 'utf8'),
}));
const outsideAdapters = files.filter((f) => !f.rel.startsWith(path.join('packages', 'adapters')));

describe('hard rules', () => {
  it('scans the app, the adapters and the native plugin', () => {
    expect(files.some((f) => f.rel.endsWith('DeviceProbePlugin.java'))).toBe(true);
    expect(files.some((f) => f.rel.startsWith(path.join('packages', 'adapters')))).toBe(true);
  });

  it('vendor names appear only inside packages/adapters', () => {
    const vendor = /upstox|truedata|fyers|dhan|zerodha|kiteconnect|angelone|smartapi/i;
    expect(outsideAdapters.filter((f) => vendor.test(f.text)).map((f) => f.rel)).toEqual([]);
  });

  it('exchange archive addresses appear only inside packages/adapters', () => {
    const archive = /nseindia\.com|bseindia\.com/i;
    expect(outsideAdapters.filter((f) => archive.test(f.text)).map((f) => f.rel)).toEqual([]);
  });

  it('no code places real orders (no order-placement calls anywhere)', () => {
    const orderCall = /place_?order|placeOrder|\/orders?\/place|order\/regular/i;
    expect(files.filter((f) => orderCall.test(f.text)).map((f) => f.rel)).toEqual([]);
  });

  it('no broker order client exists, even unused', () => {
    const broker = /orderClient|OrderClient|broker[_-]?order|submitOrderToBroker/;
    expect(files.filter((f) => broker.test(f.text)).map((f) => f.rel)).toEqual([]);
  });

  it('the engine is pure: no clock, randomness, network, database or timers', () => {
    const engine = files.filter(
      (f) =>
        f.rel.startsWith(path.join('packages', 'engine')) && !/(\.test|testing)\.ts$/.test(f.rel),
    );
    expect(engine.length).toBeGreaterThan(0);
    const impure =
      /Date\.now|new Date\(\)|Math\.random|performance\.now|setTimeout|setInterval|fetch\(|from '(node:|pg|kysely|ioredis|undici|ws|@capacitor)/;
    expect(engine.filter((f) => impure.test(f.text)).map((f) => f.rel)).toEqual([]);
  });

  it('the data token is never put in web storage or plain preferences', () => {
    const plain = /localStorage|sessionStorage|Preferences\.set|CapacitorKV\.set\([^)]*token/i;
    const offenders = files
      .filter((f) => f.rel.startsWith('apps'))
      .filter((f) => plain.test(f.text))
      .map((f) => f.rel);
    expect(offenders).toEqual([]);
  });
});
