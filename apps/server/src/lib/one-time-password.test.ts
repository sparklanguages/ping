import { describe, expect, it } from 'vitest';
import { oneTimePasswordEmail } from './one-time-password';

const mail = oneTimePasswordEmail({
  to: 'rosa@example.com',
  otp: '012345',
  appUrl: 'https://staging.ping.sparklanguages.com/',
});

/** The HTML as a reader sees it: tags dropped, entities decoded, one line per paragraph. */
function visibleText(html: string): string {
  return html
    .replace(/<\/p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&#39;', '’')
    .replaceAll('&amp;', '&')
    .trim();
}

describe('oneTimePasswordEmail', () => {
  it('has the subject, with no One-time password in it (subjects show on lock screens)', () => {
    expect(mail.to).toBe('rosa@example.com');
    expect(mail.subject).toBe('Your Ping sign-in code');
  });

  it('calls the One-time password a code, the word Gmail may look for (#152)', () => {
    expect(mail.subject).toMatch(/\bcode\b/);
  });

  it('introduces the One-time password with a sentence naming a code, as login emails Gmail recognises do (#152)', () => {
    const textLines = mail.text.split('\n').filter(Boolean);
    const htmlLines = visibleText(mail.html).split('\n').filter(Boolean);
    expect(textLines.slice(0, 2)).toEqual(['Use this code to sign in to Ping:', '012345']);
    expect(htmlLines.slice(0, 2)).toEqual(['Use this code to sign in to Ping:', '012345']);
  });

  it('gives the text and HTML parts the same content in the same order', () => {
    const textLines = mail.text.split('\n').filter(Boolean);
    const htmlLines = visibleText(mail.html).split('\n').filter(Boolean);
    expect(htmlLines).toEqual(textLines);
    expect(textLines).toEqual([
      'Use this code to sign in to Ping:',
      '012345',
      'It stops working ten minutes after it was sent.',
      expect.stringContaining('change your password'),
    ]);
  });

  it('contains no other numbers, in either part', () => {
    const rest = (lines: string) => lines.replace('012345', '');
    expect(rest(mail.text)).not.toMatch(/\d/);
    expect(rest(visibleText(mail.html))).not.toMatch(/\d/);
    expect(mail.subject).not.toMatch(/\d/);
  });

  it('shows the One-time password as large, spaced text in the HTML, never an image', () => {
    expect(mail.html).not.toContain('<img');
    expect(mail.html).toMatch(/<p style="[^"]*font-size:[^"]*letter-spacing:[^"]*">012345<\/p>/);
  });

  it('sends an OTP-Token header with the app’s origin', () => {
    expect(mail.headers).toEqual({
      'OTP-Token': '"012345"; origin="https://staging.ping.sparklanguages.com"',
    });
  });
});
