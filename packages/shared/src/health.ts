// Health response shapes, shared by the API (which returns them) and the web app (which shows them).
import { z } from 'zod';

export const dependencyStatusSchema = z.enum(['ok', 'down']);
export type DependencyStatus = z.infer<typeof dependencyStatusSchema>;

export const livenessSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  version: z.string(),
  time: z.string(),
});
export type Liveness = z.infer<typeof livenessSchema>;

export const readinessSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  checks: z.object({
    postgres: dependencyStatusSchema,
    redis: dependencyStatusSchema,
  }),
});
export type Readiness = z.infer<typeof readinessSchema>;
