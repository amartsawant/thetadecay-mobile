// Backtest history sources, by the vendor-neutral id each imported day stores. The adapter
// owns the files; this only says how a source is named to users and what quality it gives.
export type HistorySourceLabel = {
  name: string;
  /** Every backtest built on this source carries this label (build reference, data quality). */
  quality: 'End-of-day backtest' | 'Intraday backtest';
};

export const HISTORY_SOURCES: Readonly<Record<string, HistorySourceLabel>> = {
  nse_eod: { name: 'NSE daily F&O files (bhavcopy)', quality: 'End-of-day backtest' },
};

export function historySourceLabel(id: string): HistorySourceLabel {
  return HISTORY_SOURCES[id] ?? { name: id, quality: 'End-of-day backtest' };
}
