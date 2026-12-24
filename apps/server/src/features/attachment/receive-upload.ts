// Receives an Attachment's body: waits for an upload slot, reads the form within the size
// limit, gives up if it stops arriving, and keeps the slot until the route has answered. It runs right after
// signedIn and the params, before anything reads the body.
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MESSAGES } from '@ping/shared';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import type { SessionEnv } from '../../auth/actor';
import { ValidationError } from '../../lib/errors';
import { liftBodyLimits } from '../../lib/request-bodies';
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

/** `body` as it arrives, failing once nothing has come for `stallMs`, however slow it is. */
function failWhenStalled(
  body: ReadableStream<Uint8Array>,
  stallMs: number,
  onStall: () => void,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream({
    async pull(controller) {
      const timer = setTimeout(() => {
        onStall();
        controller.error(new Error('The body stopped arriving'));
      }, stallMs);
      try {
        const { done, value } = await reader.read();
        if (done) controller.close();
        else controller.enqueue(value);
      } finally {
        clearTimeout(timer);
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/** Reads the form into Hono's cache, where validate('form') finds it without another copy. */
async function readForm(c: Context, stallMs: number): Promise<void> {
  let stalled = false;
  const { body } = c.req.raw;
  if (body) {
    const arriving = failWhenStalled(body, stallMs, () => {
      stalled = true;
    });
    c.req.raw = new Request(c.req.raw, { body: arriving, duplex: 'half' });
  }
  try {
    await sizeLimit(c, async () => {
      await c.req.formData();
    });
  } catch (error) {
    if (error instanceof ValidationError) throw error;
    throw fileIssue(
      stalled
        ? 'This file stopped arriving. Check your connection, then attach it again.'
        : 'That file didn’t arrive. Attach it again.',
    );
  }
}

/**
 * Reads a refused upload's body and keeps none of it. The connection would otherwise close
 * while the browser is still sending, and the browser would never see the answer.
 */
async function discardBody(c: Context, stallMs: number): Promise<void> {
  const { body } = c.req.raw;
  if (!body) return;
  const reader = failWhenStalled(body, stallMs, () => undefined).getReader();
  try {
    while (!(await reader.read()).done);
  } catch {
    // The client has gone or stalled: answer without the rest.
  }
}

export function receiveUpload({ slots, stallMs }: { slots: UploadSlots; stallMs: number }) {
  return createMiddleware<SessionEnv>(async (c, next) => {
    // Signed in by now, and a file can wait for its turn and arrive slowly.
    liftBodyLimits(c.env);
    let release: () => void;
    try {
      release = await slots.take(c.var.session.staffId, c.req.raw.signal);
    } catch (error) {
      await discardBody(c, stallMs);
      throw error;
    }
    try {
      await readForm(c, stallMs);
      await next();
    } finally {
      release();
    }
  });
}
