// A browser signing in with One-time passwords on (SIGN_IN_CODES=on), through Better
// Auth's real routes: it keeps its cookies between requests and has its own client IP.
import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { jsonHeaders, type Mailbox, type TestApp } from './test-app';

/** The cookies one browser holds: each response's Set-Cookie updates them. */
export class Browser {
  private readonly cookies = new Map<string, string>();

  constructor(
    private readonly app: TestApp['app'],
    readonly ip = uniqueIp(),
  ) {}

  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  /** The sign-in challenge's ID: the signed two_factor cookie's value, before its signature. */
  challenge(): string {
    const entry = [...this.cookies].find(([name]) => name.includes('two_factor'));
    const signed = decodeURIComponent(entry?.[1] ?? '');
    return signed.slice(0, signed.lastIndexOf('.'));
  }

  has(fragment: string): boolean {
    return [...this.cookies.keys()].some((name) => name.includes(fragment));
  }

  async post(path: string, body: unknown = {}): Promise<Response> {
    const res = await this.app.request(`/api/auth${path}`, {
      method: 'POST',
      headers: jsonHeaders({ 'fly-client-ip': this.ip, cookie: this.header() }),
      body: JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) {
      const [pair = '', ...attributes] = line.split(';');
      const [name = '', value = ''] = pair.split('=');
      const expired = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a)) || value === '';
      if (expired) this.cookies.delete(name.trim());
      else this.cookies.set(name.trim(), value);
    }
    return res;
  }

  signIn(member: { email: string; password: string }) {
    return this.post('/sign-in/email', { email: member.email, password: member.password });
  }

  sendOtp() {
    return this.post('/two-factor/send-otp');
  }

  verifyOtp(code: string, trustDevice = false) {
    return this.post('/two-factor/verify-otp', { code, trustDevice });
  }

  /**
   * Changes the signed-in Staff member's password. Better Auth's breached-password check on
   * /change-password asks Have I Been Pwned, which answers here that nothing is breached.
   */
  async changePassword(currentPassword: string, newPassword: string): Promise<Response> {
    const realFetch = globalThis.fetch;
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation((input, init) =>
        String(input).includes('pwnedpasswords.com')
          ? Promise.resolve(new Response(''))
          : realFetch(input, init),
      );
    try {
      return await this.post('/change-password', { currentPassword, newPassword });
    } finally {
      fetchSpy.mockRestore();
    }
  }
}

/** A distinct, valid IP per browser, so audit rows and rate limits stay apart. */
export function uniqueIp(): string {
  const n = Number.parseInt(randomUUID().slice(0, 6), 16);
  return `101.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}

/** The One-time password in the latest email to `email`: its 6-digit line. */
export function oneTimePasswordFor(mailbox: Mailbox, email: string): string {
  const mail = mailbox.sent.findLast(
    (sent) => sent.to === email && sent.subject === 'Your Ping sign-in code',
  );
  const otp = mail?.text.split('\n').find((line) => /^\d{6}$/.test(line));
  if (!otp) throw new Error('No one-time password email was sent to that address');
  return otp;
}
