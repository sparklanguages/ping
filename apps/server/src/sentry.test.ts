import * as Sentry from '@sentry/node';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initSentry } from './sentry';

type Envelope = Parameters<ReturnType<NonNullable<Sentry.NodeOptions['transport']>>['send']>[0];

/** A transport that keeps every envelope instead of sending it. */
function recordingTransport() {
  const envelopes: Envelope[] = [];
  const transport: NonNullable<Sentry.NodeOptions['transport']> = () => ({
    send: async (envelope) => {
      envelopes.push(envelope);
      return {};
    },
    flush: async () => true,
  });
  return { envelopes, transport };
}

/** The log lines in the envelopes, as Sentry would receive them. */
function shippedLogs(envelopes: Envelope[]) {
  return envelopes.flatMap(([, items]) =>
    items.flatMap(([header, payload]) =>
      header.type === 'log'
        ? (payload as { items: { level: string; body: string; attributes: object }[] }).items
        : [],
    ),
  );
}

const SETTINGS = { dsn: 'https://key@o1.ingest.de.sentry.io/1', environment: 'staging' } as const;

describe('server logs in Sentry', () => {
  afterEach(async () => {
    await Sentry.close();
  });

  it('ships the text of console lines, without email addresses, message bodies or objects', async () => {
    const { envelopes, transport } = recordingTransport();
    initSentry(SETTINGS, { consoleLines: true, transport });

    console.info('Invite sent to anna@example.org');
    console.error('Failed query: insert into "thread_response" ($1)\nparams: Secret body text');
    console.warn('Saving %s', 'anna@example.org', { body: 'Secret body text' });
    console.error({ body: 'Secret body text' });
    await Sentry.flush(2000);

    const logs = shippedLogs(envelopes);
    expect(logs.map(({ level, body }) => ({ level, body }))).toEqual([
      { level: 'info', body: 'Invite sent to [email]' },
      {
        level: 'error',
        body: 'Failed query: insert into "thread_response" ($1)\nparams: [redacted]',
      },
      { level: 'warn', body: 'Saving %s' },
    ]);
    const shipped = JSON.stringify(logs);
    expect(shipped).not.toContain('anna@example.org');
    expect(shipped).not.toContain('Secret body text');
  });

  it('ships no console lines unless asked to, as in the CLIs', async () => {
    const { envelopes, transport } = recordingTransport();
    initSentry(SETTINGS, { transport });

    console.log('Open this link to set the password: https://ping.example/invite/secret-token');
    await Sentry.flush(2000);

    expect(shippedLogs(envelopes)).toEqual([]);
  });

  it('never throws from a console call, even when shipping the line fails', () => {
    const { transport } = recordingTransport();
    initSentry(SETTINGS, { consoleLines: true, transport });
    const failing = vi.spyOn(Sentry.logger, 'error').mockImplementation(() => {
      throw new Error('capture failed');
    });
    try {
      expect(() => console.error('Password reset email not sent (Error)')).not.toThrow();
    } finally {
      failing.mockRestore();
    }
  });
});
