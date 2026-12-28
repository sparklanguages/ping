// The housekeeping sweepers (data-model.md › Housekeeping), as ping_system: work with no
// signed-in Staff member behind it (ADR 0004).
//
// - sweepPendingUploads deletes pending Attachments never posted within 24 hours, and
//   queues their files in the same transaction.
// - sweepFiles deletes queued files from object storage, then their queue rows. A failure
//   counts an attempt and keeps the error, and the next sweep tries again, because a
//   database transaction can't include object storage. sweepAllFiles repeats it until the
//   queue is empty.
// - sweepAuditEvents deletes audit_event rows older than a year.
//
// daily-jobs.ts runs them, each with its heartbeat.
import { PENDING_ATTACHMENT_HOURS } from '@ping/shared';
import { asc, eq, notInArray, sql } from 'drizzle-orm';
import { schema } from '../db';
import type { Storage } from '../lib/storage/storage';
import type { SystemActions } from './index';

const { attachment, auditEvent, pendingFileDeletion } = schema;

/** How many queued files one sweep takes, in one transaction. */
const FILE_BATCH = 50;
/** How much of a failure's message the queue keeps. */
const ERROR_MAX = 1000;

/**
 * Deletes up to `limit` queued files, oldest first. Rows another server is sweeping are
 * skipped, so two Machines never take the same file, and so are the keys in `except`. Deleting
 * a file that's already gone succeeds, so a retry after a crash is safe.
 */
export async function sweepFiles(
  deps: { systemActions: SystemActions; storage: Pick<Storage, 'delete'> },
  { limit = FILE_BATCH, except = [] }: { limit?: number; except?: string[] } = {},
): Promise<{ deleted: number; failed: string[] }> {
  return deps.systemActions.db.transaction(async (tx) => {
    const queued = await tx
      .select({ objectKey: pendingFileDeletion.objectKey })
      .from(pendingFileDeletion)
      .where(notInArray(pendingFileDeletion.objectKey, except))
      .orderBy(asc(pendingFileDeletion.requestedAt))
      .limit(limit)
      .for('update', { skipLocked: true });
    let deleted = 0;
    const failed: string[] = [];
    for (const { objectKey } of queued) {
      try {
        await deps.storage.delete(objectKey);
      } catch (error) {
        failed.push(objectKey);
        const message = error instanceof Error ? error.message : String(error);
        await tx
          .update(pendingFileDeletion)
          .set({
            attempts: sql`${pendingFileDeletion.attempts} + 1`,
            lastError: message.slice(0, ERROR_MAX),
          })
          .where(eq(pendingFileDeletion.objectKey, objectKey));
        continue;
      }
      deleted += 1;
      await tx.delete(pendingFileDeletion).where(eq(pendingFileDeletion.objectKey, objectKey));
    }
    return { deleted, failed };
  });
}

/**
 * Sweeps until the queue is empty, one batch at a time: a deleted Channel can leave far more
 * files than one batch, and the job runs once a day. A file that fails waits for the next run,
 * so each run counts one attempt at most. It stops when a whole batch fails, as the store is
 * then probably down.
 */
export async function sweepAllFiles(
  deps: Parameters<typeof sweepFiles>[0],
): Promise<{ deleted: number; failed: number }> {
  let total = 0;
  const allFailed: string[] = [];
  for (;;) {
    const { deleted, failed } = await sweepFiles(deps, { except: allFailed });
    total += deleted;
    allFailed.push(...failed);
    if (deleted === 0 || deleted + failed.length < FILE_BATCH) {
      return { deleted: total, failed: allFailed.length };
    }
  }
}

/**
 * Deletes pending Attachments older than 24 hours and queues their files, in one
 * statement. ping_system's policy reaches pending Attachments only.
 */
export async function sweepPendingUploads(deps: {
  systemActions: SystemActions;
}): Promise<{ swept: number }> {
  const result = await deps.systemActions.db.execute(sql`
    with swept as (
      delete from ${attachment}
       where ${attachment.channelId} is null
         and ${attachment.createdAt} < now() - make_interval(hours => ${PENDING_ATTACHMENT_HOURS})
      returning ${attachment.objectKey} as object_key)
    insert into ${pendingFileDeletion} (object_key)
    select object_key from swept
    on conflict do nothing`);
  return { swept: result.rowCount ?? 0 };
}

/** How long audit_event rows are kept (data-model.md › Housekeeping). */
const AUDIT_RETENTION = '1 year';

/** Deletes audit_event rows older than a year. */
export async function sweepAuditEvents(deps: {
  systemActions: SystemActions;
}): Promise<{ deleted: number }> {
  const result = await deps.systemActions.db
    .delete(auditEvent)
    .where(sql`${auditEvent.createdAt} < now() - ${AUDIT_RETENTION}::interval`);
  return { deleted: result.rowCount ?? 0 };
}
