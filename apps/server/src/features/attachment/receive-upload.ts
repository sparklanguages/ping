// Receives an Attachment's body: waits for an upload slot, reads the form within the size
// limit and a deadline, and keeps the slot until the route has answered. It runs right after
// signedIn and the params, before anything reads the body.
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MESSAGES } from '@ping/shared';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import type { SessionEnv } from '../../auth/actor';
import { fileIssue } from './prepare-file';
import type { UploadSlots } from './upload-slots';

/** A multipart body's own overhead (boundaries, headers) on top of the file. */
const MULTIPART_OVERHEAD = 64 * 1024;

// Stops reading past 20 MB, so a huge upload can't fill the server's memory.
const sizeLimit = bodyLimit({
  maxSize: ATTACHMENT_MAX_BYTES + MULTIPART_OVERHEAD,
  onError: () => {
    throw fileIssue(ATTACHMENT_MESSAGES.tooLarge);
  },
});

/** Reads the form into Hono's cache, where validate('form') finds it without another copy. */
const readForm = (c: Context) =>
  sizeLimit(c, async () => {
    try {
      await c.req.formData();
    } catch {
      throw fileIssue('That file didn’t arrive. Attach it again.');
    }
  });

/**
 * Reads a refused upload's body and keeps none of it. The connection would otherwise close
 * while the browser is still sending, and the browser would never see the answer.
 */
async function discardBody(c: Context): Promise<void> {
  const reader = c.req.raw.body?.getReader();
  if (!reader) return;
  try {
    while (!(await reader.read()).done);
  } catch {
    // The client has gone, so there's nobody to answer.
  }
}

/** Runs `work`, or gives up on it once `ms` have passed. */
async function within<T>(ms: number, work: Promise<T>, giveUp: () => Error): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(giveUp()), ms);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

const tooSlow = () =>
  fileIssue('This file took too long to arrive. Check your connection, then attach it again.');

export function receiveUpload({ slots, receiveMs }: { slots: UploadSlots; receiveMs: number }) {
  return createMiddleware<SessionEnv>(async (c, next) => {
    let release: () => void;
    try {
      release = await slots.take(c.var.session.staffId, c.req.raw.signal);
    } catch (error) {
      await within(receiveMs, discardBody(c), tooSlow);
      throw error;
    }
    try {
      await within(receiveMs, readForm(c), tooSlow);
      await next();
    } finally {
      release();
    }
  });
}
