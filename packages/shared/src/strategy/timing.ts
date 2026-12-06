// One short line of when a strategy enters and exits, in trading terms, shown in small grey text
// under its title on the Strategies lists: "Monthly expiry 40–50 DTE · exit 21 DTE". Worked out
// from the definition, so it is right for official and custom strategies alike, and an admin
// edit can never leave it stale. Describes the rules only.
import type { StrategyDefinition } from './definition';

function entryPart(def: StrategyDefinition): string[] {
  const days = def.entry.days;
  const first = def.legs[0]?.expiry;
  const intraday = def.exits.timeExit !== undefined;
  if (days?.kind === 'days_to_expiry' && days.max === 0) {
    return ['Expiry day only', `entry ${def.entry.time}`];
  }
  if (first?.kind === 'monthly_dte') {
    return [`Monthly expiry ${first.minDays}–${first.maxDays} DTE`];
  }
  const parts: string[] = [];
  if (intraday) parts.push('Intraday');
  if (days?.kind === 'days_to_expiry') {
    parts.push(
      days.min === days.max ? `Entry ${days.min} DTE` : `Entry ${days.min}–${days.max} DTE`,
    );
  } else if (days?.kind === 'weekdays') {
    parts.push(`Entry ${days.weekdays.map((d) => d[0] + d.slice(1).toLowerCase()).join(', ')}`);
  }
  if (intraday && !days) parts.push(`entry ${def.entry.time}`);
  return parts;
}

function exitPart(def: StrategyDefinition): string[] {
  const x = def.exits;
  const dte = x.daysToExpiryExit;
  if (dte && dte.days >= 2) return [`exit ${dte.days} DTE`];
  if (dte && dte.days === 1) return [`out ${dte.time} the day before expiry`];
  if (dte && dte.days === 0) return [`out ${dte.time} on expiry day`];
  if (x.timeExit) return [`out ${x.timeExit}`];
  if (x.expirySquareOff) return ['square off on expiry day'];
  return [];
}

export function timingLine(def: StrategyDefinition): string {
  const parts = [...entryPart(def), ...exitPart(def)];
  const line = parts.join(' · ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}
