import { CHARGES, FILL_MODEL, MARGIN } from '@optiq/config';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { positionPnl } from '../market';
import type { Position } from '../types';
import { chargesFor } from './charges';
import { fillPrice } from './fill';
import { balances, fillLines, type LedgerLine } from './ledger';
import { instanceMargin } from './margin';

function pos(over: Partial<Position>): Position {
  return {
    positionId: 'L#1',
    legId: 'L',
    instrumentKey: 'X:2026-12-01:24000:CE',
    side: 'sell',
    optionType: 'CE',
    expiry: '2026-12-01',
    strikePaise: 2_400_000,
    quantity: 50,
    lots: 1,
    entryPricePaise: 10_000,
    otmSteps: 0,
    open: true,
    ...over,
  };
}

describe('fill model', () => {
  it('moves the price against the user by the slippage, never below one tick', () => {
    expect(fillPrice('buy', 10_000, 5, FILL_MODEL)).toEqual({
      pricePaise: 10_010,
      slippagePaise: 10,
    });
    expect(fillPrice('sell', 10_000, 5, FILL_MODEL)).toEqual({
      pricePaise: 9_990,
      slippagePaise: 10,
    });
    expect(fillPrice('sell', 5, 5, FILL_MODEL)).toEqual({ pricePaise: 5, slippagePaise: 0 });
  });
});

describe('charges', () => {
  it('adds the parts and charges STT only on sells and stamp duty only on buys', () => {
    const sell = chargesFor(
      { side: 'sell', pricePaise: 10_000, quantity: 50, exchange: 'NSE' },
      CHARGES,
    );
    const buy = chargesFor(
      { side: 'buy', pricePaise: 10_000, quantity: 50, exchange: 'NSE' },
      CHARGES,
    );
    expect(sell.sttPaise).toBeGreaterThan(0);
    expect(sell.stampPaise).toBe(0);
    expect(buy.sttPaise).toBe(0);
    expect(buy.stampPaise).toBeGreaterThan(0);
    for (const c of [sell, buy]) {
      expect(c.totalPaise).toBe(
        c.brokeragePaise + c.sttPaise + c.exchangePaise + c.sebiPaise + c.stampPaise + c.gstPaise,
      );
      expect(Number.isInteger(c.totalPaise)).toBe(true);
    }
  });
});

describe('margin', () => {
  it('a bought option blocks its premium', () => {
    expect(instanceMargin([pos({ side: 'buy' })], 2_400_000, MARGIN)).toBe(10_000 * 50);
  });

  it('a hedge caps a sold option at the spread width', () => {
    const sell = pos({});
    const naked = instanceMargin([sell], 2_400_000, MARGIN);
    const hedge = pos({
      positionId: 'H#1',
      side: 'buy',
      strikePaise: 2_420_000,
      entryPricePaise: 2_000,
    });
    const spread = instanceMargin([sell, hedge], 2_400_000, MARGIN);
    expect(spread).toBe(20_000 * 50 + 2_000 * 50);
    expect(spread).toBeLessThan(naked);
  });

  it('a short strangle is charged on its larger side plus the other side premium', () => {
    const call = pos({ strikePaise: 2_450_000, entryPricePaise: 8_000 });
    const put = pos({
      positionId: 'P#1',
      optionType: 'PE',
      strikePaise: 2_350_000,
      entryPricePaise: 9_000,
    });
    const naked = Math.ceil((2_400_000 * MARGIN.nakedShortBps) / 10_000) * 50;
    // Equal sides: the put side is charged, plus the call premium.
    expect(instanceMargin([call, put], 2_400_000, MARGIN)).toBe(naked + 8_000 * 50);
    // About half of charging both sides in full.
    expect(instanceMargin([call, put], 2_400_000, MARGIN)).toBeLessThan(naked * 2);
  });

  it('an iron condor is charged on one wing width plus the other side premium', () => {
    const sc = pos({ positionId: 'SC#1', strikePaise: 2_450_000, entryPricePaise: 8_000 });
    const bc = pos({
      positionId: 'BC#1',
      side: 'buy',
      strikePaise: 2_500_000,
      entryPricePaise: 3_000,
    });
    const sp = pos({
      positionId: 'SP#1',
      optionType: 'PE',
      strikePaise: 2_350_000,
      entryPricePaise: 9_000,
    });
    const bp = pos({
      positionId: 'BP#1',
      side: 'buy',
      optionType: 'PE',
      strikePaise: 2_250_000,
      entryPricePaise: 2_000,
    });
    // Put wing 1,000 points is wider than the call wing 500 points.
    expect(instanceMargin([sc, bc, sp, bp], 2_400_000, MARGIN)).toBe(
      (3_000 + 2_000) * 50 + 100_000 * 50 + 8_000 * 50,
    );
  });

  it('sold calls and puts on different expiries do not offset', () => {
    const call = pos({});
    const put = pos({ positionId: 'P#1', optionType: 'PE', expiry: '2026-12-08' });
    expect(instanceMargin([call, put], 2_400_000, MARGIN)).toBe(
      instanceMargin([call], 2_400_000, MARGIN) + instanceMargin([put], 2_400_000, MARGIN),
    );
  });

  it('a put hedge must be below the sold put, and a call hedge above the sold call', () => {
    const sell = pos({ optionType: 'PE' });
    const wrongSide = pos({
      positionId: 'H#1',
      side: 'buy',
      optionType: 'PE',
      strikePaise: 2_420_000,
    });
    expect(instanceMargin([sell, wrongSide], 2_400_000, MARGIN)).toBe(
      instanceMargin([sell], 2_400_000, MARGIN) + 10_000 * 50,
    );
  });
});

// Property: run random open and close trades through the ledger arithmetic, as the shard does,
// and check the books always balance and every rupee of margin comes back once all is closed.
describe('ledger reconciles', () => {
  const trade = fc.record({
    side: fc.constantFrom('buy' as const, 'sell' as const),
    open: fc.integer({ min: 5, max: 50_000 }),
    close: fc.integer({ min: 5, max: 50_000 }),
    lots: fc.integer({ min: 1, max: 4 }),
    strikeSteps: fc.integer({ min: -10, max: 10 }),
    type: fc.constantFrom('CE' as const, 'PE' as const),
  });

  it('available = capital + realised - charges - margin, and margin returns to zero', () => {
    fc.assert(
      fc.property(
        fc.array(trade, { minLength: 1, maxLength: 12 }),
        fc.boolean(),
        (trades, closeAll) => {
          const capital = 100_000_000;
          const lines: LedgerLine[] = [
            { key: 'open', kind: 'opening_capital', amountPaise: capital, note: '' },
          ];
          const positions: Position[] = [];
          let expectedRealised = 0;
          let expectedCharges = 0;
          const spot = 2_400_000;
          const apply = (legKey: string, change: () => { pnl: number; charges: number }): void => {
            const before = instanceMargin(positions, spot, MARGIN);
            const { pnl, charges } = change();
            const after = instanceMargin(positions, spot, MARGIN);
            lines.push(
              ...fillLines({
                legKey,
                kind: 'realised_pnl',
                realisedPnlPaise: pnl,
                chargesPaise: charges,
                marginBeforePaise: before,
                marginAfterPaise: after,
                label: legKey,
              }),
            );
          };
          trades.forEach((t, i) => {
            const quantity = t.lots * 50;
            apply(`o${i}`, () => {
              positions.push(
                pos({
                  positionId: `P${i}`,
                  side: t.side,
                  optionType: t.type,
                  strikePaise: spot + t.strikeSteps * 5_000,
                  entryPricePaise: t.open,
                  quantity,
                  lots: t.lots,
                }),
              );
              const c = chargesFor(
                { side: t.side, pricePaise: t.open, quantity, exchange: 'NSE' },
                CHARGES,
              );
              expectedCharges += c.totalPaise;
              return { pnl: 0, charges: c.totalPaise };
            });
          });
          if (closeAll) {
            trades.forEach((t, i) => {
              apply(`c${i}`, () => {
                const p = positions.find((x) => x.positionId === `P${i}`);
                if (!p) throw new Error('missing');
                p.open = false;
                const pnl = positionPnl(p, t.close);
                expectedRealised += pnl;
                const side = t.side === 'buy' ? 'sell' : 'buy';
                const c = chargesFor(
                  { side, pricePaise: t.close, quantity: p.quantity, exchange: 'NSE' },
                  CHARGES,
                );
                expectedCharges += c.totalPaise;
                return { pnl, charges: c.totalPaise };
              });
            });
          }
          const b = balances(lines);
          expect(b.availablePaise).toBe(
            capital + b.realisedPnlPaise - b.chargesPaise - b.marginInUsePaise,
          );
          expect(b.capitalPaise).toBe(capital);
          expect(b.realisedPnlPaise).toBe(expectedRealised);
          expect(b.chargesPaise).toBe(expectedCharges);
          expect(b.marginInUsePaise).toBe(instanceMargin(positions, spot, MARGIN));
          expect(b.marginInUsePaise).toBeGreaterThanOrEqual(0);
          if (closeAll) expect(b.marginInUsePaise).toBe(0);
          // Every ledger key is unique, so replaying a fill can be refused by the database.
          expect(new Set(lines.map((l) => l.key)).size).toBe(lines.length);
        },
      ),
    );
  });
});
