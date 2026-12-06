// Per-user paper assumptions (amar, 28 Nov 2026): each user may set their own fill slippage,
// charge rates and margin share. Any field left empty uses the default in ./paper.ts.
// A change applies to fills from then on; each fill records the figures it used.
import { CHARGES, FILL_MODEL, MARGIN } from './paper';

/** How a figure is stored: ticks, paise, parts per 10,000,000, or basis points. */
export type PaperSettingUnit = 'ticks' | 'paise' | 'perTenMillion' | 'bps';

export const PAPER_SETTING_FIELDS = [
  {
    key: 'slippageTicks',
    group: 'fill',
    label: 'Slippage per leg',
    unit: 'ticks',
    min: 0,
    max: 50,
    default: FILL_MODEL.slippageTicks,
  },
  {
    key: 'brokeragePerOrderPaise',
    group: 'charges',
    label: 'Brokerage per order',
    unit: 'paise',
    min: 0,
    max: 100_000,
    default: CHARGES.brokeragePerOrderPaise,
  },
  {
    key: 'sttSellPerTenMillion',
    group: 'charges',
    label: 'STT on sells',
    unit: 'perTenMillion',
    min: 0,
    max: 1_000_000,
    default: CHARGES.sttSellPerTenMillion,
  },
  {
    key: 'exchangeNsePerTenMillion',
    group: 'charges',
    label: 'Exchange charges (NSE)',
    unit: 'perTenMillion',
    min: 0,
    max: 1_000_000,
    default: CHARGES.exchangePerTenMillion.NSE,
  },
  {
    key: 'exchangeBsePerTenMillion',
    group: 'charges',
    label: 'Exchange charges (BSE)',
    unit: 'perTenMillion',
    min: 0,
    max: 1_000_000,
    default: CHARGES.exchangePerTenMillion.BSE,
  },
  {
    key: 'sebiPerTenMillion',
    group: 'charges',
    label: 'SEBI fee',
    unit: 'perTenMillion',
    min: 0,
    max: 1_000_000,
    default: CHARGES.sebiPerTenMillion,
  },
  {
    key: 'stampBuyPerTenMillion',
    group: 'charges',
    label: 'Stamp duty on buys',
    unit: 'perTenMillion',
    min: 0,
    max: 1_000_000,
    default: CHARGES.stampBuyPerTenMillion,
  },
  {
    key: 'gstBps',
    group: 'charges',
    label: 'GST',
    unit: 'bps',
    min: 0,
    max: 5_000,
    default: CHARGES.gstBps,
  },
  {
    key: 'nakedShortBps',
    group: 'margin',
    label: 'Margin on an unhedged sold option (share of index value)',
    unit: 'bps',
    min: 100,
    max: 10_000,
    default: MARGIN.nakedShortBps,
  },
] as const;

export type PaperSettingKey = (typeof PAPER_SETTING_FIELDS)[number]['key'];
export type PaperOverrides = Partial<Record<PaperSettingKey, number>>;

export type PaperModel = {
  fill: { slippageTicks: number };
  charges: {
    brokeragePerOrderPaise: number;
    sttSellPerTenMillion: number;
    exchangePerTenMillion: Readonly<Record<string, number>>;
    sebiPerTenMillion: number;
    stampBuyPerTenMillion: number;
    gstBps: number;
  };
  margin: { nakedShortBps: number };
  /** The default model versions, plus "+custom" when any figure is the user's own. */
  version: string;
  /** Only the figures the user set (valid ones), for the record on each fill. */
  overrides: PaperOverrides;
};

/** Keeps only known, whole, in-range figures, so a bad saved value falls back to the default. */
export function cleanOverrides(raw: unknown): PaperOverrides {
  const out: PaperOverrides = {};
  if (!raw || typeof raw !== 'object') return out;
  const record = raw as Record<string, unknown>;
  for (const f of PAPER_SETTING_FIELDS) {
    const v = record[f.key];
    if (typeof v === 'number' && Number.isInteger(v) && v >= f.min && v <= f.max) out[f.key] = v;
  }
  return out;
}

export function paperModel(raw?: unknown): PaperModel {
  const o = cleanOverrides(raw);
  const custom = Object.keys(o).length > 0;
  return {
    fill: { slippageTicks: o.slippageTicks ?? FILL_MODEL.slippageTicks },
    charges: {
      brokeragePerOrderPaise: o.brokeragePerOrderPaise ?? CHARGES.brokeragePerOrderPaise,
      sttSellPerTenMillion: o.sttSellPerTenMillion ?? CHARGES.sttSellPerTenMillion,
      exchangePerTenMillion: {
        NSE: o.exchangeNsePerTenMillion ?? CHARGES.exchangePerTenMillion.NSE,
        BSE: o.exchangeBsePerTenMillion ?? CHARGES.exchangePerTenMillion.BSE,
      },
      sebiPerTenMillion: o.sebiPerTenMillion ?? CHARGES.sebiPerTenMillion,
      stampBuyPerTenMillion: o.stampBuyPerTenMillion ?? CHARGES.stampBuyPerTenMillion,
      gstBps: o.gstBps ?? CHARGES.gstBps,
    },
    margin: { nakedShortBps: o.nakedShortBps ?? MARGIN.nakedShortBps },
    version: `${FILL_MODEL.version}/${CHARGES.version}/${MARGIN.version}${custom ? '+custom' : ''}`,
    overrides: o,
  };
}
