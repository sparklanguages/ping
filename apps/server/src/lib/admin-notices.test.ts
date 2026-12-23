import { describe, expect, it } from 'vitest';
import { type AdminChange, adminChangeNotice } from './admin-notices';

const marta = { id: 'marta', name: 'Marta <b>Ruiz</b>', email: 'marta@example.com' };
const jordi = { id: 'jordi', name: 'Jordi Puig', email: 'jordi@example.com' };
const doug = { id: 'doug', email: 'doug@example.com' };

const notice = (to: { id: string; email: string }, change: AdminChange, person = jordi) =>
  adminChangeNotice({ to, change, actor: marta, person, appUrl: 'https://ping.example/' });

describe('adminChangeNotice', () => {
  it('names people, never addresses, and escapes the names in the HTML', () => {
    for (const change of ['invited', 'promoted', 'demoted'] as const) {
      const mail = notice(doug, change);
      expect(mail.to).toBe('doug@example.com');
      expect(mail.text).toContain('Jordi Puig');
      expect(mail.text).not.toContain('@example.com');
      expect(mail.html).toContain('Marta &lt;b&gt;Ruiz&lt;/b&gt;');
    }
  });

  it('tells the Admin who did it how to act if it wasn’t them', () => {
    expect(notice(marta, 'invited').text).toContain(
      'reset your password now and tell the other Admins: https://ping.example/forgot-password',
    );
  });

  it('speaks to the person who was made a Member', () => {
    expect(notice(jordi, 'demoted').text).toContain('You’re no longer an Admin.');
  });
});
