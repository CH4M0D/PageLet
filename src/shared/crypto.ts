/**
 * Small, dependency-free crypto helpers for tokens.
 *
 * Every secret token we hand out (sessions, setup, password reset, invites)
 * is random, and only its SHA-256 hash is stored. A leaked database therefore
 * can't be used to sign in. SHA-256 (not argon2) is right here because the
 * tokens are 32 random bytes, which can't be guessed, so slow hashing adds nothing.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** A URL-safe random token, 32 bytes (256 bits) by default. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Compares two strings in constant time, so response timing reveals nothing. */
export function safeEqual(a: string, b: string): boolean {
  // Hashing first gives equal-length buffers, which timingSafeEqual requires.
  return timingSafeEqual(
    createHash('sha256').update(a).digest(),
    createHash('sha256').update(b).digest(),
  );
}
