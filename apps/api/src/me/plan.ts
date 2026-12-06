// The plan a user is on. Google Play billing (Phase 8) sets plan_code.
import type { PlanCode } from '@optiq/config';

export function planOf(user: { plan_code: string }): PlanCode {
  return user.plan_code === 'pro' ? 'pro' : 'free';
}
