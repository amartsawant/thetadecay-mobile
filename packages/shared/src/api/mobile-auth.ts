// Request and response shapes for the phone app's sign-in, device and data-connection routes.
// The app signs in with a short-lived access token and a refresh token kept in the Android
// Keystore (design doc, security section); the website's cookie sessions are not used here.
//
// Hard rule: the user's market-data token never reaches the server. The data-connection
// schema is strict, so a request carrying any other field (a token included) is refused.
import { z } from 'zod';

const email = z.email().max(254);
const password = z.string().min(10).max(128);

/** The phone's own identity: a random id made once per install, plus what it runs. */
export const deviceInfoSchema = z.strictObject({
  installId: z.uuid(),
  platform: z.enum(['android', 'ios']),
  model: z.string().max(100).optional(),
  appVersion: z.string().max(40).optional(),
});
export type DeviceInfo = z.infer<typeof deviceInfoSchema>;

export const signUpRequestSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  email,
  password,
});
export type SignUpRequest = z.infer<typeof signUpRequestSchema>;

export const signInRequestSchema = z.strictObject({
  email,
  password: z.string().min(1).max(128),
  device: deviceInfoSchema,
});
export type SignInRequest = z.infer<typeof signInRequestSchema>;

export const googleSignInRequestSchema = z.strictObject({
  idToken: z.string().min(20).max(4096),
  device: deviceInfoSchema,
});
export type GoogleSignInRequest = z.infer<typeof googleSignInRequestSchema>;

export const refreshRequestSchema = z.strictObject({ refreshToken: z.string().min(16).max(256) });
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

export const emailOnlyRequestSchema = z.strictObject({ email });
export type EmailOnlyRequest = z.infer<typeof emailOnlyRequestSchema>;

export const authTokensSchema = z.object({
  accessToken: z.string(),
  /** ISO time the access token stops working; refresh before then. */
  accessExpiresAt: z.string(),
  refreshToken: z.string(),
  refreshExpiresAt: z.string(),
});
export type AuthTokens = z.infer<typeof authTokensSchema>;

export const signInResponseSchema = authTokensSchema.extend({
  user: z.object({ id: z.string(), name: z.string(), email: z.string() }),
  deviceId: z.string(),
});
export type SignInResponse = z.infer<typeof signInResponseSchema>;

/** Which data source the phone uses, by the adapter's id. Never the vendor's token. */
export const dataSourceIdSchema = z.enum(['primary']);

export const dataConnectionRequestSchema = z.strictObject({
  source: dataSourceIdSchema,
  /** The day the token stops working, as the user's broker states it (IST date). */
  expiresOn: z.iso.date(),
});
export type DataConnectionRequest = z.infer<typeof dataConnectionRequestSchema>;

export const dataConnectionResponseSchema = z.object({
  connection: z
    .object({
      source: dataSourceIdSchema,
      expiresOn: z.string(),
      connectedAt: z.string(),
    })
    .nullable(),
});
export type DataConnectionResponse = z.infer<typeof dataConnectionResponseSchema>;
