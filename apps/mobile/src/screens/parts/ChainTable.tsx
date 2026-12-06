// A compact option chain: call and put last prices and deltas either side of the strike, the
// at-the-money row marked. A late price shows a dash for its delta and is greyed out.
import type { ReactElement } from 'react';
import type { ChainSide, OptionChain } from '../../market/chain';

const price = (s: ChainSide | null): string =>
  s?.pricePaise == null ? '–' : (s.pricePaise / 100).toFixed(2);
const delta = (s: ChainSide | null): string => (s?.greeks ? s.greeks.delta.toFixed(2) : '–');

export function ChainTable({ chain }: { chain: OptionChain }): ReactElement {
  return (
    <table className="chain small" aria-label={`Option chain, expiry ${chain.expiry}`}>
      <thead>
        <tr>
          <th>Δ</th>
          <th>Call</th>
          <th>Strike</th>
          <th>Put</th>
          <th>Δ</th>
        </tr>
      </thead>
      <tbody>
        {chain.rows.map((r) => (
          <tr key={r.strikePaise} className={r.atm ? 'atm' : ''}>
            <td className={r.ce?.fresh ? '' : 'late'}>{delta(r.ce)}</td>
            <td className={r.ce?.fresh ? '' : 'late'}>{price(r.ce)}</td>
            <th scope="row">{r.strikePaise / 100}</th>
            <td className={r.pe?.fresh ? '' : 'late'}>{price(r.pe)}</td>
            <td className={r.pe?.fresh ? '' : 'late'}>{delta(r.pe)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
