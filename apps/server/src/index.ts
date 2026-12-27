import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { getRequestListener } from '@hono/node-server';
import { isPasswordCompromised } from 'better-auth/plugins';
import { createApp } from './app';
import { createAuth } from './auth';
import { loadEnvLocal, readConfig } from './config';
import { createDatabase } from './db';
import { createBackgroundWork } from './lib/background-work';
import { createMailerFromConfig } from './lib/email';
import { createHeartbeat } from './lib/monitoring/heartbeat';
import { createNeonReader } from './lib/monitoring/neon';
import { limitArrivingBodies } from './lib/request-bodies';
import { createStorage } from './lib/storage/storage';
import { captureError, flushSentry, initSentry } from './sentry';
import { createSystemActions } from './system-actions';
import { housekeepingJobs, startDailyJobs } from './system-actions/daily-jobs';

loadEnvLocal();
const config = readConfig();
initSentry(config.sentry, { consoleLines: true });
const port = Number(process.env.PORT ?? '3000');
const webDistDir =
  process.env.WEB_DIST_DIR ?? fileURLToPath(new URL('../../web/dist', import.meta.url));

const database = createDatabase(config.databaseUrl);
const systemActions = createSystemActions(config.systemDatabaseUrl);
const mailer = createMailerFromConfig(config.email);
const storage = config.storage && createStorage(config.storage);
const background = createBackgroundWork();
const auth = createAuth(database, config.auth, {
  mailer,
  appUrl: config.auth.baseUrl,
  isPasswordCompromised,
  // Sentry is a no-op until initSentry has a DSN.
  reportError: (error) =>
    captureError(error, { method: 'POST', path: '/api/auth/request-password-reset' }),
  background,
});

const app = createApp({
  auth,
  database,
  invites: {
    mailer,
    systemActions,
    appUrl: config.auth.baseUrl,
    isPasswordCompromised,
  },
  trustedOrigins: config.auth.trustedOrigins,
  environment: config.environment,
  formerOrigins: config.formerOrigins,
  ...(storage && { storage }),
  // In development Vite serves the SPA; the server only serves a build that exists.
  ...(existsSync(webDistDir) && { webDistDir }),
  ...(config.sentry && { sentry: config.sentry, captureError }),
});

// The sweepers (data-model.md › Housekeeping) and the quota check (platform.md ›
// Monitoring), each with its Better Stack heartbeat. Heartbeats are prod only.
const { heartbeats, neon } = config.monitoring;
const heartbeat = (url: string | undefined, job: string) =>
  createHeartbeat(url, {
    reportError: (error) => captureError(error, { method: 'HEARTBEAT', path: job }),
  });
const sweepers = startDailyJobs(
  housekeepingJobs({
    systemActions,
    storage,
    heartbeats: {
      pendingUploadSweep: heartbeat(heartbeats.pendingUploadSweep, 'pending-upload-sweeper'),
      fileSweep: heartbeat(heartbeats.fileSweep, 'file-deletion-sweeper'),
      auditRetentionSweep: heartbeat(
        heartbeats.auditRetentionSweep,
        'audit-event-retention-sweeper',
      ),
    },
    ...(heartbeats.quotaCheck && {
      quotaCheck: {
        heartbeat: heartbeat(heartbeats.quotaCheck, 'quota-check'),
        neon: neon && { reader: createNeonReader(neon), backupSchedule: neon.backupSchedule },
      },
    }),
  }),
  (error, job) => captureError(error, { method: 'DAILY_JOB', path: job }),
);

const server = createServer(limitArrivingBodies(getRequestListener(app.fetch)));
server.listen(port, () => {
  console.log(`Ping server listening on http://localhost:${port}`);
});

/**
 * How long a shutdown waits for reset emails on their way out. Fly kills the Machine 5
 * seconds after its signal, and closing the database and Sentry need some of that.
 */
const BACKGROUND_WORK_MS = 2500;

// Fly stops a Machine with SIGINT (then SIGKILL), and Docker with SIGTERM. Node as PID 1
// ignores both unless handled.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close();
    sweepers.stop();
    void Promise.race([background.settled(), setTimeout(BACKGROUND_WORK_MS)])
      .then(() => Promise.allSettled([database.close(), systemActions.close(), flushSentry()]))
      .then(() => process.exit(0));
  });
}
