/**
 * Background work, in the app process itself, so there is no cron to set
 * up on the server. Every minute each job is asked to run; each job decides
 * for itself whether it is due (a backup once a day, an update check once a
 * day, cleanup every hour). Jobs run one after another, never overlapping.
 *
 * Scheduled publishing needs no job: a page's visibility is decided by its
 * publish time when it is read.
 */
export interface Job {
  name: string;
  run(): Promise<void> | void;
}

export interface Scheduler {
  stop(): void;
  /** Runs every job once now (used by tests and at startup). */
  tick(): Promise<void>;
}

export function startScheduler(options: {
  jobs: readonly Job[];
  intervalMs?: number;
  /** Wait before the first run, so startup isn't slowed. */
  firstRunMs?: number;
  onError: (job: string, error: unknown) => void;
}): Scheduler {
  const interval = options.intervalMs ?? 60_000;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running: Promise<void> | undefined;

  const tick = async (): Promise<void> => {
    for (const job of options.jobs) {
      if (stopped) return;
      try {
        await job.run();
      } catch (error) {
        options.onError(job.name, error);
      }
    }
  };

  const schedule = (delay: number): void => {
    if (stopped) return;
    timer = setTimeout(() => {
      running = tick().finally(() => {
        running = undefined;
        schedule(interval);
      });
    }, delay);
    // A pending tick must not keep the process alive at shutdown.
    timer.unref();
  };
  schedule(options.firstRunMs ?? interval);

  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
    tick: () => running ?? tick(),
  };
}
