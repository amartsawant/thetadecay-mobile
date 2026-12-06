// The one line Account shows about where the user's strategies run.
import { istTime } from '@optiq/shared';
import type { RunnerStatus } from './runner';

export function runStatusText(s: RunnerStatus): string {
  switch (s.kind) {
    case 'idle':
      return 'Strategies run on this phone while Optiq is open. Connect your price data to start.';
    case 'running': {
      const waiting = s.pending ? ` ${s.pending} record(s) waiting to be saved.` : '';
      const last = s.lastMinute ? ` Last checked at ${istTime(s.lastMinute)}.` : '';
      return `Running on this phone.${last}${waiting}`;
    }
    case 'offline':
      return `No connection to Optiq. ${s.pending} record(s) will be saved when it is back.`;
    case 'other_phone':
      return `Your strategies are running on another phone (${s.holder}).`;
  }
}
