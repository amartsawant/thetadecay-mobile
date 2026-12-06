// The user's own paper assumptions, and deleting the account. Shared by the API (validates)
// and the web app (types). Figures are stored in the engine's units: ticks, paise, parts per
// 10,000,000, or basis points; the screen converts them for display.
import { z } from 'zod';

export const paperSettingFieldSchema = z.object({
  key: z.string(),
  group: z.enum(['fill', 'charges', 'margin']),
  label: z.string(),
  unit: z.enum(['ticks', 'paise', 'perTenMillion', 'bps']),
  min: z.number().int(),
  max: z.number().int(),
  defaultValue: z.number().int(),
  /** The user's own figure, or null when the default applies. */
  value: z.number().int().nullable(),
});
export type PaperSettingField = z.infer<typeof paperSettingFieldSchema>;

export const paperSettingsResponseSchema = z.object({
  fields: z.array(paperSettingFieldSchema),
  /** True when any figure is the user's own. */
  custom: z.boolean(),
});
export type PaperSettingsResponse = z.infer<typeof paperSettingsResponseSchema>;

/** Every field the user wants changed: a whole number, or null to go back to the default. */
export const paperSettingsUpdateSchema = z.object({
  overrides: z.record(z.string().max(64), z.number().int().nullable()),
});
export type PaperSettingsUpdate = z.infer<typeof paperSettingsUpdateSchema>;

export const ACCOUNT_DELETE_CONFIRMATION = 'DELETE';

export const deleteAccountRequestSchema = z.object({
  /** Required when the account has a password; Google-only accounts have none. */
  password: z.string().max(200).optional(),
  confirm: z.literal(ACCOUNT_DELETE_CONFIRMATION),
});
export type DeleteAccountRequest = z.infer<typeof deleteAccountRequestSchema>;
