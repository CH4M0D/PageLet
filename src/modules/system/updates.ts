/**
 * "Is there a newer version?" Checked against the project's GitHub Releases
 * once a day, when turned on (it is by default; the System screen turns it
 * off). The request carries nothing about the site: GitHub sees only that
 * this server asked for the latest release.
 *
 * The release notes are shown as plain text, never as HTML.
 */
import { z } from 'zod';
import { PROJECT_REPO } from '../../shared/project.js';
import { DAY, HOUR, type Clock } from '../../shared/time.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import type { WebFetch } from '../../shared/web.js';
import { defineSetting, type SettingsService } from '../settings/settings.service.js';

const NOTES_MAX = 20_000;

export const updateCheckEnabled = defineSetting('updates.check', z.boolean(), true);

const latestSchema = z.object({
  version: z.string(),
  notes: z.string(),
  url: z.string(),
  publishedAt: z.number().nullable(),
});

export const lastUpdateCheck = defineSetting(
  'updates.last',
  z
    .object({
      checkedAt: z.number(),
      /** null when the check failed. */
      latest: latestSchema.nullable(),
      error: z.string().nullable(),
    })
    .nullable(),
  null,
);

export type UpdateCheck = NonNullable<ReturnType<typeof lastUpdateCheck.schema.parse>>;

const releaseAnswer = z.object({
  tag_name: z.string().max(50),
  body: z.string().nullable().optional(),
  html_url: z.string(),
  published_at: z.string().nullable().optional(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
});

/** "v1.2.3" → [1, 2, 3]; anything else → undefined. Pre-release suffixes are ignored. */
export function parseVersion(raw: string): [number, number, number] | undefined {
  const match = /^v?(\d+)\.(\d+)\.(\d+)/.exec(raw.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

/** "1.2.3-rc.2" → ["rc", "2"]; a release → []. Build metadata (+…) is ignored. */
function preRelease(raw: string): string[] {
  const match = /^v?\d+\.\d+\.\d+-([0-9A-Za-z.-]+)/.exec(raw.trim());
  return match?.[1] ? match[1].split('.') : [];
}

/** Compares pre-release parts the way semver does: numbers as numbers, below words. */
function comparePreRelease(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return b.length - a.length; // a release is newest
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1;
    if (x === y) continue;
    const xNumber = /^\d+$/.test(x);
    const yNumber = /^\d+$/.test(y);
    if (xNumber && yNumber) return Number(x) - Number(y);
    if (xNumber !== yNumber) return xNumber ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

export function isNewer(candidate: string, current: string): boolean {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (const i of [0, 1, 2] as const) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return comparePreRelease(preRelease(candidate), preRelease(current)) > 0;
}

export interface UpdatesService {
  enabled(): boolean;
  setEnabled(actor: Actor, on: boolean): void;
  last(): UpdateCheck | null;
  /** The newer release, if the last check found one. */
  available(): UpdateCheck['latest'];
  /** Asks GitHub now. */
  check(actor?: Actor): Promise<UpdateCheck>;
  /** Run by the scheduler: checks when a day has passed (an hour after a failure). */
  runScheduled(): Promise<void>;
}

export function createUpdatesService(deps: {
  settings: SettingsService;
  fetch: WebFetch;
  version: string;
  clock: Clock;
}): UpdatesService {
  const { settings } = deps;

  const check = async (): Promise<UpdateCheck> => {
    const checkedAt = deps.clock();
    let result: UpdateCheck;
    try {
      const response = await deps.fetch(
        `https://api.github.com/repos/${PROJECT_REPO}/releases/latest`,
        {
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
          headers: {
            accept: 'application/vnd.github+json',
            'user-agent': 'docsite-update-check',
          },
        },
      );
      if (response.status === 404) {
        await response.body?.cancel();
        result = { checkedAt, latest: null, error: 'No releases have been published yet.' };
      } else if (!response.ok) {
        await response.body?.cancel();
        result = { checkedAt, latest: null, error: `GitHub answered ${String(response.status)}.` };
      } else {
        const text = await response.text();
        if (text.length > 1_000_000) throw new Error('The answer was too large.');
        const release = releaseAnswer.parse(JSON.parse(text));
        const url = release.html_url.startsWith('https://github.com/') ? release.html_url : '';
        const published = release.published_at ? Date.parse(release.published_at) : NaN;
        result = {
          checkedAt,
          error: null,
          latest: {
            version: release.tag_name.replace(/^v/, ''),
            notes: (release.body ?? '').slice(0, NOTES_MAX),
            url,
            publishedAt: Number.isNaN(published) ? null : published,
          },
        };
      }
    } catch (error) {
      result = {
        checkedAt,
        latest: null,
        error:
          error instanceof Error && error.name === 'TimeoutError'
            ? 'GitHub did not answer in time.'
            : "GitHub couldn't be reached.",
      };
    }
    settings.set(lastUpdateCheck, result);
    return result;
  };

  const last = () => settings.get(lastUpdateCheck);

  return {
    enabled: () => settings.get(updateCheckEnabled),
    setEnabled(actor, on) {
      assertCan(actor, 'system.view');
      settings.set(updateCheckEnabled, on);
    },
    last,
    available() {
      const latest = last()?.latest;
      return latest && isNewer(latest.version, deps.version) ? latest : null;
    },
    check(actor) {
      if (actor) assertCan(actor, 'system.view');
      return check();
    },
    async runScheduled() {
      if (!settings.get(updateCheckEnabled)) return;
      const previous = last();
      const wait = previous?.error ? HOUR : DAY;
      if (previous && deps.clock() - previous.checkedAt < wait) return;
      await check();
    },
  };
}
