// Password hashing with argon2id (security checklist, development guide section 9).
// @node-rs/argon2 ships prebuilt binaries, so it installs without a compiler.
import { hash, verify } from '@node-rs/argon2';

export async function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(data: { hash: string; password: string }): Promise<boolean> {
  try {
    return await verify(data.hash, data.password);
  } catch {
    // A malformed hash is a failed sign-in, never a crash.
    return false;
  }
}
