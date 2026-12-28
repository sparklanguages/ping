// The daily housekeeping run: the sweepers (sweepers.ts), each with its Better Stack
// heartbeat, then the quota check (platform.md › Monitoring), in the server process once
// at start and then once a day, all in one go. Running more often, or at other times,
// would keep Neon awake (platform.md › Let Neon sleep).
import type { Heartbeat } from '../lib/monitoring/heartbeat';
import type { Storage } from '../lib/storage/storage';
import type { SystemActions } from './index';
import { checkQuotas, type QuotaSources } from './quota-check';
import { sweepAllFiles, sweepAuditEvents, sweepPendingUploads } from './sweepers';

/** One job of the daily run. A job that throws is reported, and the others still run. */
export type DailyJob = { name: string; run(): Promise<void> };

/**
 * Where a job's one line goes: the console, which ships it to Sentry Logs (ADR 0012). A
 * line is one string of IDs and counts, never a value that came from a Staff member.
 */
export type JobLog = { info(line: string): void; warn(line: string): void };

/**
 * The daily housekeeping jobs. Each sweeper requests its heartbeat after a successful run;
 * a failed run sends nothing, so Better Stack alerts when the ping is late. The file
 * sweeper runs only where storage is set up, and the quota check only where it has a
 * heartbeat to report to (prod), and it reports a breach as a failure at once. Each run
 * logs one line: a sweeper's counts, or the quota check's result. A run that throws logs
 * nothing here; startDailyJobs reports it.
 */
export function housekeepingJobs(deps: {
  systemActions: SystemActions;
  storage: Pick<Storage, 'delete' | 'totalBytes'> | undefined;
  heartbeats: {
    pendingUploadSweep: Heartbeat;
    fileSweep: Heartbeat;
    auditRetentionSweep: Heartbeat;
  };
  quotaCheck?: { heartbeat: Heartbeat; neon: QuotaSources['neon'] };
  log?: JobLog;
}): DailyJob[] {
  const { systemActions, storage, heartbeats, quotaCheck, log = console } = deps;
  /** A sweep returns its line, and whether it's a warning. */
  type Sweep = () => Promise<{ line: string; warn?: boolean }>;
  const sweeper = (name: string, sweep: Sweep, heartbeat: Heartbeat) => ({
    name,
    run: async () => {
      const { line, warn } = await sweep();
      if (warn) log.warn(`${name}: ${line}`);
      else log.info(`${name}: ${line}`);
      await heartbeat.succeed();
    },
  });
  const jobs: DailyJob[] = [
    sweeper(
      'pending-upload-sweeper',
      async () => {
        const { swept } = await sweepPendingUploads({ systemActions });
        return { line: `swept ${swept} pending Attachments` };
      },
      heartbeats.pendingUploadSweep,
    ),
  ];
  if (storage) {
    jobs.push(
      sweeper(
        'file-deletion-sweeper',
        async () => {
          // Counts only: a failure's message and the object keys stay in the queue table.
          const { deleted, failed } = await sweepAllFiles({ systemActions, storage });
          return { line: `deleted ${deleted} files, ${failed} failed`, warn: failed > 0 };
        },
        heartbeats.fileSweep,
      ),
    );
  }
  jobs.push(
    sweeper(
      'audit-event-retention-sweeper',
      async () => {
        const { deleted } = await sweepAuditEvents({ systemActions });
        return { line: `removed ${deleted} audit events older than a year` };
      },
      heartbeats.auditRetentionSweep,
    ),
  );
  if (quotaCheck) {
    jobs.push({
      name: 'quota-check',
      run: async () => {
        const breaches = await checkQuotas({ systemActions, storage, neon: quotaCheck.neon });
        if (breaches.length) {
          // A reading that couldn't be taken carries its source's raw error, which can hold a
          // URL; the log gets which reading failed, and the heartbeat gets the whole text.
          const lines = breaches.map((breach) =>
            breach.replace(/^(Couldn't read [^:]+):.*$/s, '$1'),
          );
          log.warn(`quota-check: ${breaches.length} problems: ${lines.join('; ')}`);
          await quotaCheck.heartbeat.fail(breaches.join('\n'));
        } else {
          log.info('quota-check: every reading is under its threshold');
          await quotaCheck.heartbeat.succeed();
        }
      },
    });
  }
  return jobs;
}

/**
 * How often the jobs run after the first run. Neon's Free plan suspends a compute after 5
 * minutes with no queries, so anything near that keeps prod awake all day (#134). Pending
 * Attachments wait 24 hours anyway, so a daily sweep loses nothing.
 */
export const RUN_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * Runs every job once at start, then every 24 hours, one after another, one run at a time,
 * until stopped. The first run is at start because every deploy restarts the countdown: a
 * deploy or a staging wake has woken the database already. A job that fails goes to
 * `reportError` and the next job still runs; the next day tries again.
 */
export function startDailyJobs(
  jobs: readonly DailyJob[],
  reportError: (error: unknown, job: string) => void,
): { stop(): void } {
  let running = false;
  const runAll = async () => {
    if (running) return;
    running = true;
    try {
      for (const job of jobs) {
        try {
          await job.run();
        } catch (error) {
          reportError(error, job.name);
        }
      }
    } finally {
      running = false;
    }
  };
  void runAll();
  const timer = setInterval(() => void runAll(), RUN_EVERY_MS);
  timer.unref();
  return { stop: () => clearInterval(timer) };
}
