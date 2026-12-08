/**
 * "Update now" in the admin (owners only, after their password).
 *
 * The app can't update itself: that needs control of Docker, which is control
 * of the whole server. So the app only leaves an empty file in the data
 * folder, `update-request`. The installer sets up a systemd unit on the server
 * that notices it and runs `docsite update` as root: the same backup, health
 * check and automatic rollback as on the command line, always to the newest
 * release. The file's contents are never read, so the app can't choose what
 * runs or which version.
 *
 * The server reports progress in `update-status.json`, and `updater.json`
 * says the helper is installed (sites installed before it existed get it with
 * their next `sudo docsite update`).
 */
import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { conflict } from '../../shared/errors.js';
import { MINUTE, type Clock } from '../../shared/time.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';

const REQUEST = 'update-request';
const STATUS = 'update-status.json';
const READY = 'updater.json';

/** If the server hasn't picked a request up by then, the helper isn't running. */
export const PICKUP_TIMEOUT = 2 * MINUTE;
/** The helper itself gives up after 30 minutes. */
export const RUN_TIMEOUT = 35 * MINUTE;

const statusSchema = z.object({
  state: z.enum(['requested', 'running', 'done', 'failed']),
  step: z.string().max(40),
  from: z.string().max(50),
  to: z.string().max(50),
  message: z.string().max(1000),
  at: z.number(),
});

export type UpdateStatus = z.infer<typeof statusSchema>;

export interface UpdaterService {
  /** The server has the helper that "Update now" needs. */
  ready(): boolean;
  /** The last update asked for in the admin, as the server reported it. */
  status(): UpdateStatus | null;
  /** An update was asked for and hasn't finished (or timed out). */
  busy(): boolean;
  /** Asks the server to update to the newest release. */
  request(actor: Actor): void;
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

export function createUpdaterService(deps: {
  dataDir: string;
  version: string;
  clock: Clock;
}): UpdaterService {
  const file = (name: string) => path.join(deps.dataDir, name);

  const status = (): UpdateStatus | null => {
    const parsed = statusSchema.safeParse(readJson(file(STATUS)));
    if (!parsed.success) return null;
    const current = parsed.data;
    const age = deps.clock() - current.at;
    // A request nobody picked up, or a run that never finished: say so,
    // rather than showing "updating…" forever.
    if (current.state === 'requested' && age > PICKUP_TIMEOUT) {
      return { ...current, state: 'failed', step: 'not-started' };
    }
    if (current.state === 'running' && age > RUN_TIMEOUT) {
      return { ...current, state: 'failed', step: 'timed-out' };
    }
    return current;
  };

  const busy = () => {
    const state = status()?.state;
    return state === 'requested' || state === 'running';
  };

  return {
    ready() {
      const marker = readJson(file(READY));
      return (
        typeof marker === 'object' && marker !== null && 'ready' in marker && marker.ready === true
      );
    },
    status,
    busy,
    request(actor) {
      assertCan(actor, 'system.update');
      if (busy()) throw conflict('system.update.busy');
      const next: UpdateStatus = {
        state: 'requested',
        step: 'waiting',
        from: deps.version,
        to: '',
        message: '',
        at: deps.clock(),
      };
      const temporary = file(`.${STATUS}.${randomBytes(6).toString('hex')}`);
      try {
        writeFileSync(temporary, JSON.stringify(next));
        renameSync(temporary, file(STATUS));
        writeFileSync(file(REQUEST), '');
      } catch (error) {
        rmSync(temporary, { force: true });
        throw error;
      }
    },
  };
}
