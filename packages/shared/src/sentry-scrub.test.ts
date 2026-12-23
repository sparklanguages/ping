import { describe, expect, it } from 'vitest';
import { scrubSentryBreadcrumb, scrubSentryEvent, scrubSentryLog } from './sentry-scrub';

describe('scrubSentryEvent', () => {
  it('drops request bodies, cookies, query strings and credential headers', () => {
    const scrubbed = scrubSentryEvent({
      message: 'boom',
      request: {
        url: 'https://ping.sparklanguages.com/api/auth/sign-in/email',
        method: 'POST',
        data: '{"email":"jordi.puig@example.com","password":"hunter2hunter2"}',
        cookies: { 'better-auth.session_token': 'abc' },
        query_string: 'email=jordi.puig%40example.com',
        headers: {
          cookie: 'better-auth.session_token=abc',
          Authorization: 'Bearer abc',
          'content-type': 'application/json',
        },
      },
    });

    expect(scrubbed.request).toEqual({
      url: 'https://ping.sparklanguages.com/api/auth/sign-in/email',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
    });
    expect(scrubbed.message).toBe('boom');
  });

  it('keeps only the user id', () => {
    const scrubbed = scrubSentryEvent({
      user: {
        id: 'staff-1',
        email: 'jordi.puig@example.com',
        ip_address: '10.0.0.1',
        username: 'Jordi',
      },
    });
    expect(scrubbed.user).toEqual({ id: 'staff-1' });
  });

  it('removes email addresses from the message, exception values and breadcrumbs', () => {
    const scrubbed = scrubSentryEvent({
      message: 'No Staff member for Jordi.Puig@example.com',
      exception: { values: [{ type: 'Error', value: 'duplicate key: anna@example.org' }] },
      breadcrumbs: [{ message: 'signing in anna@example.org', category: 'console' }],
    });
    expect(scrubbed.message).toBe('No Staff member for [email]');
    expect(scrubbed.exception?.values?.[0]?.value).toBe('duplicate key: [email]');
    expect(scrubbed.breadcrumbs?.[0]?.message).toBe('signing in [email]');
  });

  it('drops query parameters from failed-query errors, which carry message bodies', () => {
    const scrubbed = scrubSentryEvent({
      exception: {
        values: [
          {
            type: 'DrizzleQueryError',
            value:
              'Failed query: insert into "thread" ("body") values ($1)\nparams: Secret body text',
          },
        ],
      },
    });
    expect(scrubbed.exception?.values?.[0]?.value).toBe(
      'Failed query: insert into "thread" ("body") values ($1)\nparams: [redacted]',
    );
  });

  it('drops breadcrumb data, where console arguments and fetch URLs live', () => {
    const crumb = scrubSentryBreadcrumb({
      category: 'console',
      message: 'saving anna@example.org',
      data: { arguments: ['saving', 'anna@example.org', { body: 'Secret body text' }] },
    });
    expect(crumb).toEqual({ category: 'console', message: 'saving [email]' });
  });

  it('drops the query string and fragment from the URL and the referer', () => {
    const scrubbed = scrubSentryEvent({
      request: {
        url: 'https://ping.sparklanguages.com/invite?email=anna%40example.org#token=abc',
        headers: { Referer: 'https://ping.sparklanguages.com/reset?email=anna%40example.org' },
      },
    });
    expect(scrubbed.request).toEqual({
      url: 'https://ping.sparklanguages.com/invite',
      headers: { Referer: 'https://ping.sparklanguages.com/reset' },
    });
  });

  it('drops extra data, which can carry anything', () => {
    const scrubbed = scrubSentryEvent({ message: 'boom', extra: { body: 'Secret body text' } });
    expect(scrubbed).toEqual({ message: 'boom' });
  });

  it('leaves an event with nothing to scrub alone', () => {
    expect(scrubSentryEvent({ message: 'plain' })).toEqual({ message: 'plain' });
  });
});

describe('scrubSentryLog', () => {
  it('redacts email addresses in the log line', () => {
    const log = scrubSentryLog({ level: 'info', message: 'Invite sent to anna@example.org' });
    expect(log).toEqual({ level: 'info', message: 'Invite sent to [email]', attributes: {} });
  });

  it('redacts the bound values of a failed query, which can be message bodies', () => {
    const log = scrubSentryLog({
      level: 'error',
      message: 'Failed query: insert into "thread_response" values ($1)\nparams: Secret body text',
    });
    expect(log.message).toBe(
      'Failed query: insert into "thread_response" values ($1)\nparams: [redacted]',
    );
  });

  it('drops the query string and fragment of any URL in the line, which can carry a token', () => {
    const log = scrubSentryLog({
      level: 'warn',
      message:
        'Invalid callbackURL: https://ping.example/reset?token=abc123&x=1 then http://a.test/p#t=9.',
    });
    expect(log.message).toBe(
      'Invalid callbackURL: https://ping.example/reset then http://a.test/p',
    );
  });

  it("drops console arguments and the scope's user email and name", () => {
    const log = scrubSentryLog({
      level: 'warn',
      message: 'saving [email]',
      attributes: {
        'sentry.origin': 'auto.log.console',
        'sentry.environment': 'production',
        'sentry.release': 'abc123',
        'sentry.message.template': 'saving %s',
        'sentry.message.parameter.0': 'anna@example.org',
        'sentry.message.parameter.1': { body: 'Secret body text' },
        'user.id': 'staff-1',
        'user.email': 'anna@example.org',
        'user.name': 'Anna',
        body: 'Secret body text',
      },
    });
    expect(log.attributes).toEqual({
      'sentry.origin': 'auto.log.console',
      'sentry.environment': 'production',
      'sentry.release': 'abc123',
      'user.id': 'staff-1',
    });
  });
});

describe('redacting long text', () => {
  const elapsed = (run: () => void) => {
    const start = Date.now();
    run();
    return Date.now() - start;
  };

  // Each took seconds to minutes when its pattern rescanned the text from every position.
  it.each([
    ['one long word', 'a'.repeat(100_000)],
    ['many @ signs', 'a@'.repeat(50_000)],
    ['a long domain with no ending', `a@${'b.'.repeat(50_000)}`],
    ['many unbroken URLs', 'http://'.repeat(30_000)],
  ])('takes time in proportion to its length: %s', (_case, message) => {
    expect(elapsed(() => scrubSentryLog({ level: 'warn', message }))).toBeLessThan(500);
  });

  it('still removes every address, whatever surrounds it', () => {
    const redact = (message: string) => scrubSentryLog({ level: 'warn', message }).message;
    expect(redact(`${'a'.repeat(5_000)}@example.org`)).toBe('[email]');
    expect(redact(`${'a'.repeat(5_000)} anna@example.org`)).toBe(`${'a'.repeat(5_000)} [email]`);
    expect(redact('<anna@example.org>, x@y, b@c@example.org')).toBe('<[email]>, x@y, b@[email]');
    expect(redact('anna@mail.example.org1 (Anna@Example.ORG)')).toBe('[email]1 ([email])');
  });
});
