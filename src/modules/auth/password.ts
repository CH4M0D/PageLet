/**
 * Password hashing and the password rules.
 *
 * argon2id with the OWASP-recommended minimum (19 MiB memory, 2 passes, 1
 * thread). It takes about 30 ms per hash, which is slow for an attacker
 * with a stolen database and fine for a person signing in. The low
 * parallelism keeps memory use predictable on a 1 GB server.
 */
import { hash, verify } from '@node-rs/argon2';
import { z } from 'zod';

// Algorithm 2 is argon2id in @node-rs/argon2's const enum, which
// isolatedModules can't import, so the value is written out.
const ARGON2ID = 2;
const OPTIONS = { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 };

export const PASSWORD_MIN = 10;
/** Long enough for passphrases; short enough that hashing can't be abused for DoS. */
export const PASSWORD_MAX = 200;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, 'validation.passwordTooShort')
  .max(PASSWORD_MAX, 'validation.passwordTooLong');

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    // A malformed hash means "doesn't match", never a crash on the sign-in page.
    return false;
  }
}

/**
 * Hash of a random password, verified against when an email has no account.
 * That makes "no such user" take as long as "wrong password", so response
 * times don't reveal which emails are registered.
 */
let dummyHash: Promise<string> | undefined;
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword(`dummy-${Math.random()}`);
  return dummyHash;
}
