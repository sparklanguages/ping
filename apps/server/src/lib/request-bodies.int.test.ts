// Limits on bodies that are still arriving, over real connections to the real app: in-process
// requests always arrive whole.
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { type AddressInfo, connect, type Socket } from 'node:net';
import { getRequestListener } from '@hono/node-server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createStaffMember } from '../db/test-support';
import { createTestApp, jsonHeaders, startSession, type TestApp } from '../test/test-app';
import { limitArrivingBodies } from './request-bodies';

const ARRIVAL_MS = 400;
let testApp: TestApp;
let server: Server;
const sockets: Socket[] = [];

beforeAll(async () => {
  testApp = createTestApp();
  server = createServer(
    limitArrivingBodies(getRequestListener(testApp.app.fetch), {
      arrivalMs: ARRIVAL_MS,
      maxPerClient: 2,
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterEach(() => {
  for (const socket of sockets.splice(0)) socket.destroy();
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await testApp.close();
});

/** A request that says it has 100 bytes and sends `body`. Tells what came back, and when it closed. */
function send(options: {
  method?: string;
  path?: string;
  ip: string;
  body?: string;
  chunked?: boolean;
  host?: string;
}) {
  const { method = 'POST', path = '/api/auth/sign-in/email', ip, body = '{' } = options;
  const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
  sockets.push(socket);
  const started = Date.now();
  let received = '';
  socket.on('data', (data) => {
    received += data.toString();
  });
  socket.on('error', () => undefined);
  const closed = new Promise<{ received: string; afterMs: number }>((resolve) => {
    socket.on('close', () => resolve({ received, afterMs: Date.now() - started }));
  });
  socket.write(
    `${method} ${path} HTTP/1.1\r\nHost: ${options.host ?? 'localhost'}\r\nFly-Client-IP: ${ip}\r\n` +
      `Content-Type: application/json\r\n` +
      (options.chunked
        ? `Transfer-Encoding: chunked\r\n\r\n1\r\n{\r\n`
        : `Content-Length: 100\r\n\r\n${body}`),
  );
  return { socket, closed };
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('a body that is still arriving', () => {
  it.each([
    '/healthz',
    '/api/channels/a#/attachments',
    '/api/channels/a?/attachments',
    '/api/channels/../attachments',
    '/api/channels/./attachments',
    '/api/channels/%2e%2e/attachments',
    '/api/channels/a\\b/attachments',
    '/api/channels/a/attachments',
  ])('is cut off, and reported to nobody, when it comes in chunks to %s', async (path) => {
    const reported = testApp.reported.length;
    const { socket, closed } = send({ path, ip: '192.0.2.7', chunked: true });
    const { afterMs } = await closed;
    expect(socket.destroyed).toBe(true);
    expect(afterMs).toBeLessThan(ARRIVAL_MS + 1000);
    await wait(50);
    expect(testApp.reported.slice(reported)).toEqual([]);
  });

  it.each([
    ['a public route', 'POST', '/api/auth/sign-in/email'],
    ['a public route of Ping’s own', 'POST', '/api/email-change/confirm'],
    ['the Sentry tunnel', 'POST', '/api/monitoring'],
    ['a route that needs a session', 'POST', '/api/channels'],
    ['a route that reads no body', 'GET', '/healthz'],
    ['an unknown path', 'POST', '/nothing-here'],
  ])('is cut off after the time limit on %s', async (_name, method, path) => {
    const reported = testApp.reported.length;
    const { closed } = send({ method, path, ip: '192.0.2.1' });
    const { afterMs } = await closed;
    expect(afterMs).toBeLessThan(ARRIVAL_MS + 1000);
    await wait(50);
    expect(testApp.reported).toHaveLength(reported);
  });

  it('is cut off when the address is an Attachment’s and the Host header is not valid', async () => {
    const path = `/api/channels/${randomUUID()}/attachments`;
    const { closed } = send({ path, ip: '192.0.2.8', host: 'not a host', chunked: true });
    expect((await closed).afterMs).toBeLessThan(ARRIVAL_MS + 1000);
  });

  it('is cut off even while bytes keep coming', async () => {
    const { socket, closed } = send({ ip: '192.0.2.2' });
    const drip = setInterval(() => socket.write(' '), 50);
    const { received, afterMs } = await closed;
    clearInterval(drip);
    expect(received).toContain('408 Request Timeout');
    expect(afterMs).toBeLessThan(ARRIVAL_MS + 1000);
  });

  it('closes soon after a signed-out person tries to add an Attachment', async () => {
    const path = `/api/channels/${randomUUID()}/attachments`;
    const { received, afterMs } = await send({ path, ip: '192.0.2.3' }).closed;
    expect(received).toContain('401 Unauthorized');
    expect(afterMs).toBeLessThan(2000);
  });

  it('has longer when a signed-in Staff member adds an Attachment, and doesn’t count', async () => {
    const cookie = await startSession(testApp, (await createStaffMember()).id);
    const form = '--x\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\n';
    const end = 'hello\r\n--x--\r\n';
    const headers = jsonHeaders({
      cookie,
      'fly-client-ip': '192.0.2.9',
      'content-type': 'multipart/form-data; boundary=x',
      'content-length': String(form.length + end.length),
    });
    const lines = Object.entries(headers).map(([name, value]) => `${name}: ${value}\r\n`);
    // One more than a client may have arriving at once.
    const uploads: { socket: Socket; answer: Promise<string> }[] = [];
    for (let i = 0; i < 3; i += 1) {
      const socket = connect((server.address() as AddressInfo).port, '127.0.0.1');
      sockets.push(socket);
      const answer = new Promise<string>((resolve) => {
        socket.once('data', (data) => resolve(data.toString()));
        socket.once('close', () => resolve('closed'));
      });
      socket.write(
        `POST /api/channels/${randomUUID()}/attachments HTTP/1.1\r\nHost: localhost\r\n` +
          `${lines.join('')}\r\n${form}`,
      );
      uploads.push({ socket, answer });
      await wait(100);
    }
    await wait(ARRIVAL_MS * 2);
    for (const { socket } of uploads) socket.write(end);
    // The whole file arrived, and then there was no such Channel.
    for (const { answer } of uploads) expect(await answer).toContain('404 Not Found');
  });

  it('is refused past the limit for one client, and nobody else is', async () => {
    send({ ip: '192.0.2.4' });
    send({ ip: '192.0.2.4' });
    await wait(50);
    const third = send({ ip: '192.0.2.4' });
    const other = send({ ip: '192.0.2.5', body: JSON.stringify({ email: 'x' }).padEnd(100) });
    await wait(150);
    other.socket.end();
    const refused = await third.closed;
    expect(refused.received).toContain('429 Too Many Requests');
    expect(refused.received).toContain('"code":"rate_limited"');
    expect((await other.closed).received).not.toContain('429');
  });

  it('gives its place back once it has arrived or been cut off', async () => {
    const whole = JSON.stringify({ email: 'x' }).padEnd(100);
    for (let i = 0; i < 4; i += 1) {
      // Not sign-in, which has a rate limit of its own.
      const { socket, closed } = send({ path: '/api/channels', ip: '192.0.2.6', body: whole });
      await wait(100);
      socket.end();
      expect((await closed).received).toContain('401 Unauthorized');
    }
    await Promise.all([1, 2].map(() => send({ ip: '192.0.2.6' }).closed));
    const { received } = await send({ ip: '192.0.2.6' }).closed;
    expect(received).toContain('408 Request Timeout');
  });
});
