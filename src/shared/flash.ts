/**
 * One-time confirmation messages ("Saved", "Signed out") shown on the page a
 * form redirects to. The cookie holds only a message key, and only keys in
 * this list are accepted, so a crafted cookie can't inject text.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { MessageKey } from '../i18n/index.js';

const FLASH_COOKIE = 'docsite_flash';

const FLASH_KEYS = [
  'auth.login.signedOut',
  'auth.login.passwordChanged',
  'account.profile.saved',
  'account.password.changed',
  'account.sessions.revoked',
  'account.sessions.revokedOthers',
  'spaces.created',
  'spaces.saved',
  'spaces.deleted',
  'pages.created',
  'pages.saved',
  'pages.published',
  'pages.unpublished',
  'pages.deleted',
  'history.restored',
  'importMd.imported',
  'media.uploaded',
  'media.saved',
  'media.deleted',
  'users.inviteRevoked',
  'users.roleChanged',
  'users.removed',
  'invite.welcome',
  'settings.saved',
  'settings.email.removed',
  'settings.stats.turnedOff',
  'admin.dashboard.checklistClosed',
  'appearance.saved',
  'appearance.logoSaved',
  'appearance.logoRemoved',
  'appearance.faviconSaved',
  'appearance.faviconRemoved',
  'backups.created',
  'backups.scheduleSaved',
  'system.updates.checked',
  'system.updates.saved',
] as const satisfies readonly MessageKey[];

export type FlashKey = (typeof FLASH_KEYS)[number];

export function setFlash(reply: FastifyReply, key: FlashKey): void {
  reply.setCookie(FLASH_COOKIE, key, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: 'auto',
    maxAge: 60,
  });
}

/** Reads and clears the flash message, if any. */
export function takeFlash(request: FastifyRequest, reply: FastifyReply): FlashKey | undefined {
  const value = request.cookies[FLASH_COOKIE];
  if (value === undefined) return undefined;
  reply.clearCookie(FLASH_COOKIE, { path: '/' });
  return (FLASH_KEYS as readonly string[]).includes(value) ? (value as FlashKey) : undefined;
}
