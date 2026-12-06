// Estimated charges for one executed order leg (placeholder rates in @optiq/config CHARGES).
// Each part is rounded to the nearest paisa on its own, as a contract note shows them.
import type { Side } from '@optiq/shared';

export type ChargeRates = {
  brokeragePerOrderPaise: number;
  sttSellPerTenMillion: number;
  exchangePerTenMillion: Readonly<Record<string, number>>;
  sebiPerTenMillion: number;
  stampBuyPerTenMillion: number;
  gstBps: number;
};

export type Charges = {
  brokeragePaise: number;
  sttPaise: number;
  exchangePaise: number;
  sebiPaise: number;
  stampPaise: number;
  gstPaise: number;
  totalPaise: number;
};

const TEN_MILLION = 10_000_000;

function part(turnover: number, perTenMillion: number): number {
  return Math.round((turnover * perTenMillion) / TEN_MILLION);
}

export function chargesFor(
  input: { side: Side; pricePaise: number; quantity: number; exchange: string },
  rates: ChargeRates,
): Charges {
  const turnover = input.pricePaise * input.quantity;
  const brokeragePaise = rates.brokeragePerOrderPaise;
  const sttPaise = input.side === 'sell' ? part(turnover, rates.sttSellPerTenMillion) : 0;
  const exchangePaise = part(turnover, rates.exchangePerTenMillion[input.exchange] ?? 0);
  const sebiPaise = part(turnover, rates.sebiPerTenMillion);
  const stampPaise = input.side === 'buy' ? part(turnover, rates.stampBuyPerTenMillion) : 0;
  const gstPaise = Math.round(
    ((brokeragePaise + exchangePaise + sebiPaise) * rates.gstBps) / 10_000,
  );
  return {
    brokeragePaise,
    sttPaise,
    exchangePaise,
    sebiPaise,
    stampPaise,
    gstPaise,
    totalPaise: brokeragePaise + sttPaise + exchangePaise + sebiPaise + stampPaise + gstPaise,
  };
}
