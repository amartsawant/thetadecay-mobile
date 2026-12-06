// Strategy validation, run by the API, the worker and the web app with the same code.
// Order: schema, then logic (things the schema cannot see), then the index check, which needs
// the expiries an index actually lists. Every problem comes back as a typed issue with a plain
// message; nothing throws for a bad strategy.
import { addedLots, exitIssues, ruleConflicts, shadowedBy } from './rule-checks';
import {
  strategyDefinitionSchema,
  type LegSpec,
  type StrategyDefinition,
  type TriggerSpec,
} from './definition';

export type ComplexityLimits = {
  maxLegs: number;
  maxRules: number;
  /** Most lots an instance may hold at once, counting every leg and hedge. */
  maxLots: number;
};

export type ValidationIssue = { path: string; code: string; message: string };

export type ValidationResult =
  { ok: true; definition: StrategyDefinition } | { ok: false; issues: ValidationIssue[] };

export function validateDefinition(input: unknown, limits: ComplexityLimits): ValidationResult {
  const parsed = strategyDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join('.'),
        code: 'schema',
        message: i.message,
      })),
    };
  }
  const issues = logicIssues(parsed.data, limits);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, definition: parsed.data };
}

function minutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function logicIssues(def: StrategyDefinition, limits: ComplexityLimits): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (path: string, code: string, message: string): void => {
    issues.push({ path, code, message });
  };

  if (def.legs.length > limits.maxLegs) {
    add('legs', 'too_many_legs', `A strategy can have at most ${limits.maxLegs} legs.`);
  }
  if (def.adjustments.length > limits.maxRules) {
    add('adjustments', 'too_many_rules', `A strategy can have at most ${limits.maxRules} rules.`);
  }

  const legs = new Map<string, LegSpec>();
  def.legs.forEach((leg, i) => {
    if (leg.expiry.kind === 'monthly_dte' && leg.expiry.minDays > leg.expiry.maxDays) {
      add(
        `legs.${i}.expiry`,
        'bad_range',
        `Leg ${leg.id}'s days-to-expiry range is the wrong way round.`,
      );
    }
    if (legs.has(leg.id)) add(`legs.${i}.id`, 'duplicate_leg', `Leg ${leg.id} is listed twice.`);
    if (leg.strike.method === 'beyond_leg') {
      const ref = legs.get(leg.strike.legId);
      if (!ref) {
        add(
          `legs.${i}.strike`,
          'unknown_leg',
          `Leg ${leg.id} is placed beyond ${leg.strike.legId}, which must be an earlier leg.`,
        );
      } else if (ref.optionType !== leg.optionType) {
        add(
          `legs.${i}.strike`,
          'hedge_type_mismatch',
          `Leg ${leg.id} must be the same option type as ${ref.id} to sit beyond it.`,
        );
      }
    }
    legs.set(leg.id, leg);
  });

  const lots = def.legs.reduce((sum, l) => sum + l.lots, 0);
  if (lots > limits.maxLots) {
    add(
      'legs',
      'too_many_lots',
      `The legs add up to ${lots} lots; the limit is ${limits.maxLots}.`,
    );
  }

  const entryAt = minutes(def.entry.time);
  if (def.entry.days?.kind === 'days_to_expiry' && def.entry.days.min > def.entry.days.max) {
    add('entry.days', 'bad_range', 'The days-to-expiry range is the wrong way round.');
  }
  if (def.exits.timeExit && minutes(def.exits.timeExit) <= entryAt) {
    add('exits.timeExit', 'exit_before_entry', 'The time exit must be after the entry time.');
  }

  const hasShort = def.legs.some((l) => l.side === 'sell');
  const priorities = new Map<number, string>();
  def.adjustments.forEach((rule, i) => {
    const at = `adjustments.${i}`;
    const clash = priorities.get(rule.priority);
    if (clash) {
      add(
        `${at}.priority`,
        'priority_clash',
        `Rules ${clash} and ${rule.id} share priority ${rule.priority}; give each its own.`,
      );
    }
    priorities.set(rule.priority, rule.id);
    if (def.adjustments.findIndex((r) => r.id === rule.id) !== i) {
      add(`${at}.id`, 'duplicate_rule', `Rule ${rule.id} is listed twice.`);
    }

    const triggerLeg = triggerLegId(rule.trigger);
    if (triggerLeg && !legs.has(triggerLeg)) {
      add(
        `${at}.trigger`,
        'unknown_leg',
        `Rule ${rule.id} watches leg ${triggerLeg}, which does not exist.`,
      );
    }
    if (rule.trigger.kind === 'spot_near_short_strike' && !hasShort) {
      add(
        `${at}.trigger`,
        'never_fires',
        `Rule ${rule.id} watches short strikes, but no leg is sold.`,
      );
    }
    if (rule.trigger.kind === 'time_of_day') {
      const t = minutes(rule.trigger.time);
      const end = def.exits.timeExit ? minutes(def.exits.timeExit) : Infinity;
      if (t <= entryAt || t >= end) {
        add(`${at}.trigger`, 'never_fires', `Rule ${rule.id} is timed outside the trading window.`);
      }
    }
    const actionLeg = 'legId' in rule.action ? rule.action.legId : undefined;
    if (actionLeg && !legs.has(actionLeg)) {
      add(
        `${at}.action`,
        'unknown_leg',
        `Rule ${rule.id} acts on leg ${actionLeg}, which does not exist.`,
      );
    }
    if (lots + addedLots(rule.action, def) > limits.maxLots) {
      add(
        `${at}.action`,
        'too_many_lots',
        `Rule ${rule.id} could take the strategy over ${limits.maxLots} lots.`,
      );
    }
    if ((rule.action.kind === 'shift_sold' || rule.action.kind === 'add_wings') && !hasShort) {
      add(`${at}.action`, 'never_fires', `Rule ${rule.id} acts on sold legs, but no leg is sold.`);
    }
    const shadow = shadowedBy(rule, def);
    if (shadow) add(`${at}.trigger`, shadow.code, shadow.message);
  });
  issues.push(...ruleConflicts(def), ...exitIssues(def, legs));

  return issues;
}

function triggerLegId(trigger: TriggerSpec): string | undefined {
  return trigger.kind === 'premium_multiple' ? trigger.legId : undefined;
}
