// Sentry's beforeSend for the server and the SPA, and beforeSendLog for the server. Ping
// never sends request bodies, cookies, credentials or email addresses to Sentry
// (platform.md › Monitoring).
// Typed structurally so the shared package doesn't depend on a Sentry SDK.

/**
 * Sentry's `dataCollection` option for the server and the SPA. Sentry 11 replaced
 * `sendDefaultPii: false` with this; every category of personal or request data is off.
 * `beforeSend: scrubSentryEvent` still runs as the second line.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  databaseQueryData: false,
  stackFrameVariables: false,
  queues: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
};

type ScrubbableEvent = {
  message?: string;
  request?: {
    url?: string;
    data?: unknown;
    cookies?: unknown;
    query_string?: unknown;
    headers?: Record<string, string>;
  };
  user?: { id?: string | number };
  exception?: { values?: { value?: string }[] };
  breadcrumbs?: { message?: string; data?: unknown }[];
  extra?: unknown;
};

/**
 * A word, with the rest of the address when it starts one. Matching words that aren't
 * addresses too means the text is read once: a pattern for addresses alone rescans a long
 * word from each of its characters, which can block the server for minutes.
 */
const WORD_OR_EMAIL = /[^\s@"'<>(),;:]+(@[^\s@"'<>(),;:]+\.[a-z]{2,})?/gi;
const CREDENTIAL_HEADERS = new Set([
  'cookie',
  'set-cookie',
  'authorization',
  'proxy-authorization',
]);

/** Drizzle's failed-query errors end with the bound values, which can be message bodies. */
const QUERY_PARAMS = /\nparams: [\s\S]*$/;

/**
 * Removes email addresses and failed-query parameters from text bound for Sentry or the
 * logs, which must never hold message bodies or email addresses.
 */
export function redactSensitiveText(text: string): string {
  return text
    .replace(QUERY_PARAMS, '\nparams: [redacted]')
    .replace(WORD_OR_EMAIL, (word: string, domain?: string) => (domain ? '[email]' : word));
}

/** A URL without its query string and fragment, which can carry emails or tokens. */
function withoutQuery(url: string): string {
  return url.replace(/[?#].*$/s, '');
}

export function scrubSentryEvent<E extends ScrubbableEvent>(event: E): E {
  const { extra: _extra, ...rest } = event;
  const scrubbed = rest as E;

  if (event.request) {
    const { data: _data, cookies: _cookies, query_string: _query, ...request } = event.request;
    if (request.url !== undefined) request.url = withoutQuery(request.url);
    if (request.headers) {
      request.headers = Object.fromEntries(
        Object.entries(request.headers)
          .filter(([name]) => !CREDENTIAL_HEADERS.has(name.toLowerCase()))
          .map(([name, value]) => [
            name,
            name.toLowerCase() === 'referer' ? withoutQuery(value) : value,
          ]),
      );
    }
    scrubbed.request = request;
  }

  if (event.user) {
    scrubbed.user = event.user.id === undefined ? {} : { id: event.user.id };
  }

  if (event.message !== undefined) {
    scrubbed.message = redactSensitiveText(event.message);
  }

  if (event.exception?.values) {
    scrubbed.exception = {
      ...event.exception,
      values: event.exception.values.map((value) =>
        value.value === undefined ? value : { ...value, value: redactSensitiveText(value.value) },
      ),
    };
  }

  if (event.breadcrumbs) {
    scrubbed.breadcrumbs = event.breadcrumbs.map(scrubSentryBreadcrumb);
  }

  return scrubbed;
}

/**
 * Sentry's beforeBreadcrumb. Drops the breadcrumb's data, which holds console arguments and
 * fetch URLs, and redacts its message.
 */
export function scrubSentryBreadcrumb<B extends { message?: string; data?: unknown }>(
  breadcrumb: B,
): B {
  const { data: _data, ...rest } = breadcrumb;
  const scrubbed = rest as B;
  if (breadcrumb.message !== undefined) scrubbed.message = redactSensitiveText(breadcrumb.message);
  return scrubbed;
}

/**
 * A URL, up to its query string or fragment, which can carry a token or an email address.
 * It matches URLs without one too, for the same reason as WORD_OR_EMAIL.
 */
const URL_AND_QUERY = /(\bhttps?:\/\/[^\s?#]*)(?:[?#]\S*)?/gi;

type ScrubbableLog = { message: unknown; attributes?: Record<string, unknown> };

/** Log attributes that carry the SDK's own metadata, never what the code logged. */
function isMetadataAttribute(key: string): boolean {
  return key === 'user.id' || (key.startsWith('sentry.') && !key.startsWith('sentry.message.'));
}

/**
 * Sentry's beforeSendLog for the server. Redacts the log line, drops the query string and
 * fragment of any URL in it, such as one in a Better Auth warning, and keeps only the SDK's own
 * attributes: console arguments (`sentry.message.*`) and the scope's user email and name
 * are dropped, as is anything else attached to the line.
 */
export function scrubSentryLog<L extends ScrubbableLog>(log: L): L {
  const attributes = Object.fromEntries(
    Object.entries(log.attributes ?? {}).filter(([key]) => isMetadataAttribute(key)),
  );
  const message = redactSensitiveText(String(log.message)).replace(URL_AND_QUERY, '$1');
  return { ...log, message, attributes };
}
