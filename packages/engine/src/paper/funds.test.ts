import { describe, expect, it } from 'vitest';
import { bufferPaise, freeFundPaise, fundNeedPaise, lotsThatFit } from './funds';

describe('main fund', () => {
  it('keeps a 20% buffer on top of margin', () => {
    expect(bufferPaise(10_000_000, 2_000)).toBe(2_000_000);
    expect(bufferPaise(-5, 2_000)).toBe(0);
  });

  it('takes other runs buffers out of what is free', () => {
    expect(freeFundPaise(50_000_000, 10_000_000, 2_000)).toBe(48_000_000);
  });

  it('asks an entry for margin, buffer and charges', () => {
    const need = fundNeedPaise({
      entry: true,
      marginBeforePaise: 0,
      marginAfterPaise: 10_000_000,
      chargesPaise: 10_000,
      bufferBps: 2_000,
    });
    expect(need).toBe(12_010_000);
  });

  it('asks an adjustment only for the extra margin and charges', () => {
    const base = { entry: false, chargesPaise: 5_000, bufferBps: 2_000 };
    expect(
      fundNeedPaise({ ...base, marginBeforePaise: 10_000_000, marginAfterPaise: 11_000_000 }),
    ).toBe(1_005_000);
    // An adjustment that frees margin needs only its charges.
    expect(
      fundNeedPaise({ ...base, marginBeforePaise: 10_000_000, marginAfterPaise: 8_000_000 }),
    ).toBe(5_000);
  });

  it('works out how many lots fit', () => {
    const perLot = { marginPaise: 10_000_000, chargesPaise: 10_000 };
    expect(lotsThatFit(30_000_000, perLot, 2_000, 50)).toBe(2);
    expect(lotsThatFit(5_000_000, perLot, 2_000, 50)).toBe(0);
    expect(lotsThatFit(10_000_000_000, perLot, 2_000, 50)).toBe(50);
  });
});
