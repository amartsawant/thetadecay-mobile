// Connect the user's market-data token: check it with one read-only call, keep it in this
// phone's secure storage, then tell the server only the source id and the expiry date.
// Hard rule: the token goes to the adapter and the Keystore, never to Optiq's server.
import type { DataConnectionRequest } from '@optiq/shared';
import type { ApiResult } from '../api/client';
import { SECRET, type SecretStore } from '../native/secure';

export type ConnectDeps = {
  store: SecretStore;
  /** One read-only call through the adapter; throws when the token does not work. */
  check: (token: string) => Promise<{ spotPaise: number }>;
  /** The token's own expiry date (IST, YYYY-MM-DD), or null when it cannot be read. */
  expiresOn: (token: string) => string | null;
  save: (body: DataConnectionRequest) => Promise<ApiResult<unknown>>;
};

export type ConnectResult =
  | { ok: true; spotPaise: number; expiresOn: string }
  | {
      ok: false;
      reason: 'empty' | 'rejected' | 'need_expiry' | 'phone' | 'server';
      message: string;
    };

export async function connectDataToken(
  deps: ConnectDeps,
  rawToken: string,
  typedExpiry?: string,
): Promise<ConnectResult> {
  const token = rawToken.trim();
  if (!token) return { ok: false, reason: 'empty', message: 'Paste your token first.' };
  let spotPaise: number;
  try {
    ({ spotPaise } = await deps.check(token));
  } catch {
    return {
      ok: false,
      reason: 'rejected',
      message: "That token didn't work. Check you copied all of it, then try again.",
    };
  }
  const expiresOn = deps.expiresOn(token) ?? typedExpiry ?? null;
  if (!expiresOn || !/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) {
    return {
      ok: false,
      reason: 'need_expiry',
      message: 'Enter the expiry date shown where you created the token.',
    };
  }
  try {
    await deps.store.set(SECRET.dataToken, token);
  } catch {
    return {
      ok: false,
      reason: 'phone',
      message: "Your token works, but this phone couldn't store it safely. Try again.",
    };
  }
  const saved = await deps.save({ source: 'primary', expiresOn });
  if (!saved.ok) {
    return {
      ok: false,
      reason: 'server',
      message:
        "Your token works and is saved on this phone, but Optiq couldn't be reached. Try again.",
    };
  }
  return { ok: true, spotPaise, expiresOn };
}
