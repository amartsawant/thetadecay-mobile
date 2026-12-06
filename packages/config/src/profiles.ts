// Public profile rules (Phase 9 plan, approved by amar 29 Nov 2026). Pure: no database, no clock.
// - Handles: reserved names nobody can take, changed at most once every 30 days, and a handle
//   given up (changed or account deleted) is held for 30 days so nobody can take it over at once.
// - A short blocked-words list for handle, display name and bio. It catches the obvious;
//   reports catch the rest. amar can extend it here.
// - Reports: signed-in users only, at most 5 a day each (Q5).
export const PROFILE_RULES = {
  handleChangeDays: 30,
  handleHoldDays: 30,
  reportsPerDay: 5,
  /** Seconds a public page is served from the API's memory before it is read again. */
  cacheSeconds: 60,
  /** Public page reads per IP per minute. */
  publicReadsPerMinute: 60,
  /** Heatmap length. */
  heatmapMonths: 12,
} as const;

export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  'admin',
  'administrator',
  'api',
  'app',
  'help',
  'login',
  'me',
  'moderator',
  'official',
  'optiq',
  'optiq_official',
  'optiq_support',
  'root',
  'security',
  'settings',
  'signin',
  'sign_in',
  'signup',
  'staff',
  'support',
  'system',
  'team',
  'u',
  'www',
]);

/** Lower case, matched as whole words (split on anything that is not a letter). Extend as needed. */
export const BLOCKED_WORDS: readonly string[] = [
  'fuck',
  'shit',
  'bitch',
  'bastard',
  'chutiya',
  'madarchod',
  'behenchod',
  'bhenchod',
  'randi',
  'gandu',
];

/** Words that make a name look like Optiq or a regulator. */
const LOOKS_OFFICIAL = ['optiq', 'sebi'];

function containsBlocked(text: string): boolean {
  const words = new Set(text.toLowerCase().split(/[^a-z]+/));
  return BLOCKED_WORDS.some((w) => words.has(w));
}

/** Why this handle cannot be used, or null when it can (format is checked by the schema). */
export function handleProblem(handle: string): string | null {
  if (RESERVED_HANDLES.has(handle)) return 'That handle is reserved.';
  if (LOOKS_OFFICIAL.some((w) => handle.includes(w))) {
    return 'A handle cannot look like Optiq or the regulator.';
  }
  if (containsBlocked(handle)) return 'Please choose a different handle.';
  return null;
}

/** Why the display name or bio cannot be used, or null. */
export function profileTextProblem(text: { displayName: string; bio: string }): string | null {
  if (containsBlocked(text.displayName)) return 'Please choose a different display name.';
  if (/\boptiq\b/i.test(text.displayName)) return 'A display name cannot look like Optiq.';
  if (containsBlocked(text.bio)) return 'Please change the wording of your bio.';
  return null;
}
