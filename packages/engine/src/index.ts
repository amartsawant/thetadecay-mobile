// The pure rules engine, shared by live strategy shards and backtests. It never touches a
// database, the network, a clock or randomness: time and prices are inputs, decisions are
// outputs. See README.md.
export const ENGINE_VERSION = '1.3.1';

export * from './types';
export * from './market';
export * from './strikes';
export * from './lifecycle';
export * from './state';
export * from './evaluate';
export * from './commands';
export * from './fills';
export * from './compile';
export * from './index-check';
export * from './paper';
export * from './requests';
export * from './backtest';
export * from './greeks';
export * from './entry';
export { simulatePositions } from './orders';
export * from './entry-schedule';
// The builder's what-if lines run one rule's trigger and action on a modelled market.
export { checkTrigger } from './triggers';
export { actionOrders } from './actions';
