// Over a real socket, because a dropped or stalled connection and an answer sent before the
// body has arrived don't exist in app.request().
import { connect } from 'node:net';
import { serve } from '@hono/node-server';
import { ATTACHMENT_MAX_BYTES, UPLOADS_BUSY } from '@ping/shared';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import { afterEach, describe, expect, it } from 'vitest';
import type { SessionEnv } from '../../auth/actor';
import { errorResponse } from '../../lib/errors';
import { receiveUpload } from './receive-upload';
import { createUploadSlots } from './upload-slots';

const closers: (() => void)[] = [];
afterEach(() => {
  for (const close of closers.splice(0)) close();
});

/** A server with one route that takes an upload; `hold` keeps each one in its slot. */
async function start({ hold = Promise.resolve(), maxWaitMs = 2000, stallMs = 2000 } = {}) {
  const slots = createUploadSlots({ total: 1, perStaff: 1, waitingPerStaff: 5, maxWaitMs });
  const signedInAs = createMiddleware<SessionEnv>(async (c, next) => {
    c.set('session', { id: 'session', staffId: 'marta' });
    await next();
  });
  let entered = 0;
  const app = new Hono().post('/', signedInAs, receiveUpload({ slots, stallMs }), async (c) => {
    entered += 1;
    await hold;
    const file = (await c.req.formData()).get('file');
    return c.json({ size: file instanceof File ? file.size : null }, 201);
  });
  app.onError((error, c) => {
    const known = errorResponse(error);
    return known ? c.json(known.body, known.status) : c.text(error.message, 500);
  });
  const port = await new Promise<number>((resolve) => {
    const server = serve({ fetch: app.fetch, port: 0 }, (info) => resolve(info.port));
    closers.push(() => server.close());
  });
  const upload = (bytes: number) => {
    const body = new FormData();
    body.set('file', new File([new Uint8Array(bytes)], 'a.txt'));
    return fetch(`http://localhost:${port}/`, { method: 'POST', body });
  };
  /** Sends the headers and a little of the body, then nothing. */
  const stall = () => {
    const socket = connect(port, 'localhost');
    socket.on('error', () => undefined);
    let answer = '';
    socket.on('data', (data) => {
      answer += data.toString();
    });
    socket.write(
      'POST / HTTP/1.1\r\nHost: localhost\r\nContent-Type: multipart/form-data; boundary=x\r\n' +
        'Content-Length: 1000000\r\n\r\n--x\r\n',
    );
    closers.push(() => socket.destroy());
    return { socket, answer: () => answer };
  };
  /** Sends a whole small file, a few bytes at a time. */
  const trickle = async (pieces: number, everyMs: number) => {
    const form = '--x\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\n';
    const body = `${form}${'a'.repeat(pieces)}\r\n--x--\r\n`;
    const socket = connect(port, 'localhost');
    closers.push(() => socket.destroy());
    const answered = new Promise<string>((resolve) => {
      socket.once('data', (data) => resolve(data.toString()));
    });
    socket.write(
      'POST / HTTP/1.1\r\nHost: localhost\r\nContent-Type: multipart/form-data; boundary=x\r\n' +
        `Content-Length: ${body.length}\r\n\r\n${form}`,
    );
    for (const byte of 'a'.repeat(pieces)) {
      await sleep(everyMs);
      socket.write(byte);
    }
    socket.write('\r\n--x--\r\n');
    return answered;
  };
  return { upload, stall, trickle, entered: () => entered };
}

/** A promise a test settles by hand. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('receiveUpload', () => {
  it('makes a second upload wait for the first, then takes it', async () => {
    const { opened, open } = gate();
    const server = await start({ hold: opened });
    const both = [server.upload(10), server.upload(10)];
    await sleep(100);
    expect(server.entered()).toBe(1);
    open();
    expect((await Promise.all(both)).map((res) => res.status)).toEqual([201, 201]);
  });

  it('frees the slot when the connection drops partway through', async () => {
    const server = await start();
    const { socket } = server.stall();
    await sleep(50);
    socket.destroy();
    expect((await server.upload(10)).status).toBe(201);
  });

  it('gives up on a body that stops arriving, and frees the slot', async () => {
    const server = await start({ stallMs: 100 });
    const stalled = server.stall();
    await sleep(50);
    expect((await server.upload(10)).status).toBe(201);
    expect(stalled.answer()).toMatch(/^HTTP\/1.1 400 /);
    expect(stalled.answer()).toContain('stopped arriving');
  });

  it('keeps going while a slow body is still arriving', async () => {
    const server = await start({ stallMs: 200 });
    expect(await server.trickle(10, 50)).toMatch(/^HTTP\/1.1 201 /);
  });

  it('answers a refused upload that stalls as busy, so the composer sends it again', async () => {
    const { opened, open } = gate();
    const server = await start({ hold: opened, maxWaitMs: 50, stallMs: 100 });
    const first = server.upload(10);
    await sleep(50);
    const stalled = server.stall();
    await sleep(400);
    expect(stalled.answer()).toContain(UPLOADS_BUSY);
    open();
    expect((await first).status).toBe(201);
  });

  it('answers a refused upload of the largest size in the error envelope', async () => {
    const { opened, open } = gate();
    const server = await start({ hold: opened, maxWaitMs: 50 });
    const first = server.upload(10);
    await sleep(50);
    const refused = await server.upload(ATTACHMENT_MAX_BYTES);
    expect(refused.status).toBe(503);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(UPLOADS_BUSY);
    open();
    expect((await first).status).toBe(201);
  });
});
