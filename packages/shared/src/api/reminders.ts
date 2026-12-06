// "Remind me" for a strategy that waits for its expiry window. The server works out the day
// from the listed expiries; the browser only names the strategy and index.
import { z } from 'zod';

export const reminderRequestSchema = z.object({
  definitionId: z.string().min(1).max(120),
  index: z.string().min(1).max(40),
});
export type ReminderRequest = z.infer<typeof reminderRequestSchema>;

export const reminderSchema = z.object({
  id: z.string(),
  /** IST date the window opens, when the reminder is sent. */
  remindOn: z.string(),
  expiry: z.string(),
});
export type Reminder = z.infer<typeof reminderSchema>;

export const reminderResponseSchema = z.object({ reminder: reminderSchema.nullable() });
export type ReminderResponse = z.infer<typeof reminderResponseSchema>;
