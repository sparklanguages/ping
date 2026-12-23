// The typed errors. Routes and the permissions module throw them; one Hono onError
// (app.ts) maps them, and Hono's own HTTPExceptions, to a status and one envelope the UI
// can show: { error: { code, message, issues?, people? } }. Routes never set error statuses by
// hand. Anything else is a bug: a bare 500, reported to Sentry.
import { MENTION_OUTSIDE, type OutsidePerson, UPLOADS_BUSY } from '@ping/shared';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

abstract class AppError extends Error {
  abstract readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503;
  abstract readonly code: string;
}

/** No signed-in, active Staff member behind the request. */
export class UnauthenticatedError extends AppError {
  readonly status = 401;
  readonly code = 'unauthenticated';
  constructor(message = 'Sign in to continue.') {
    super(message);
    this.name = 'UnauthenticatedError';
  }
}

/** The actor can see the thing but can't do this to it. The message is shown in the UI. */
export class ForbiddenError extends AppError {
  readonly status = 403;
  readonly code = 'forbidden';
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

/**
 * Missing, or hidden from the actor (a Private channel they aren't in, Admins included, but
 * for a Thread shared with them).
 * The two answer the same, so a Private channel's existence never leaks.
 */
export class NotFoundError extends AppError {
  readonly status = 404;
  readonly code = 'not_found';
  /** A custom message only where nothing could leak, such as a dead invite link. */
  constructor(message = 'Not found.') {
    super(message);
    this.name = 'NotFoundError';
  }
}

/** The request clashes with the current state. The message is shown in the UI. */
export class ConflictError extends AppError {
  readonly status = 409;
  readonly code = 'conflict';
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

/**
 * A save Mentions people who are in neither the Channel nor the Thread, and doesn't say
 * whether to add them. The UI asks about `people`, then saves again with the answers.
 */
export class MentionOutsideError extends AppError {
  readonly status = 409;
  readonly code = MENTION_OUTSIDE;
  constructor(readonly people: OutsidePerson[]) {
    const names = new Intl.ListFormat('en').format(people.map((person) => person.name));
    super(
      `${names} ${people.length === 1 ? 'isn’t' : 'aren’t'} in this Channel or Thread. Choose whether to add them.`,
    );
    this.name = 'MentionOutsideError';
  }
}

/** The body is over a route's size cap. `message` says what the cap is. */
export class PayloadTooLargeError extends AppError {
  readonly status = 413;
  readonly code = 'too_large';
  constructor(message: string) {
    super(message);
    this.name = 'PayloadTooLargeError';
  }
}

/** The client sent too many requests to a rate-limited route. */
export class TooManyRequestsError extends AppError {
  readonly status = 429;
  readonly code = 'rate_limited';
  constructor(message = 'Too many attempts. Wait a minute, then try again.') {
    super(message);
    this.name = 'TooManyRequestsError';
  }
}

/**
 * A service Ping depends on is down for a moment (the breached-password check). Expected,
 * so not reported; the message is shown in the UI.
 */
export class ServiceUnavailableError extends AppError {
  readonly status = 503;
  readonly code = 'unavailable';
  constructor(message: string) {
    super(message);
    this.name = 'ServiceUnavailableError';
  }
}

/** Too many Attachments are being added at once. The composer tries again by itself. */
export class UploadsBusyError extends AppError {
  readonly status = 503;
  readonly code = UPLOADS_BUSY;
  constructor() {
    super('Ping is busy with other files. Wait a minute, then attach it again.');
    this.name = 'UploadsBusyError';
  }
}

/** One failing field, so a form can mark it. `path` is dotted, e.g. `name`. */
export type FieldIssue = { path: string; message: string };

/** The input failed its zod schema. `message` is the first issue's. */
export class ValidationError extends AppError {
  readonly status = 400;
  readonly code = 'validation';
  constructor(
    message: string,
    readonly issues: FieldIssue[] = [],
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

export type ErrorBody = {
  error: { code: string; message: string; issues?: FieldIssue[]; people?: OutsidePerson[] };
};

const CODE_BY_STATUS: Record<number, string> = {
  400: 'validation',
  401: 'unauthenticated',
  403: 'forbidden',
  404: 'not_found',
  409: 'conflict',
  429: 'rate_limited',
};

/**
 * The response for a typed error or one of Hono's own (a malformed JSON body, the Origin
 * check), or undefined for anything else.
 */
export function errorResponse(
  error: unknown,
): { status: ContentfulStatusCode; body: ErrorBody } | undefined {
  if (error instanceof ValidationError && error.issues.length > 0) {
    const { code, message, issues } = error;
    return { status: error.status, body: { error: { code, message, issues } } };
  }
  if (error instanceof MentionOutsideError) {
    const { code, message, people } = error;
    return { status: error.status, body: { error: { code, message, people } } };
  }
  if (error instanceof AppError) {
    return { status: error.status, body: { error: { code: error.code, message: error.message } } };
  }
  if (error instanceof HTTPException && error.status < 500) {
    const status = error.status as ContentfulStatusCode;
    const code = CODE_BY_STATUS[status] ?? 'request';
    return { status, body: { error: { code, message: error.message || 'Check the request.' } } };
  }
  return undefined;
}
