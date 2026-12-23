import { describe, expect, it } from 'vitest';
import {
  acceptInviteBody,
  changeEmailBody,
  changeNameBody,
  changeRoleBody,
  changeStaffEmailBody,
  emailChangeTokenBody,
  formerAdminTargetMessage,
  inviteStaffBody,
  inviteTokenBody,
  reactivateBody,
  staffParams,
} from './staff';

const messageFor = (
  result: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } },
  path: string,
) => result.error?.issues.find((issue) => issue.path.join('.') === path)?.message;

describe('inviteStaffBody', () => {
  it('trims the name and lowercases the email', () => {
    expect(
      inviteStaffBody.parse({
        name: '  Rosa Ferrer ',
        email: ' Rosa.Ferrer@Example.com ',
        role: 'admin',
        currentPassword: ' my password ',
      }),
    ).toEqual({
      name: 'Rosa Ferrer',
      email: 'rosa.ferrer@example.com',
      role: 'admin',
      currentPassword: ' my password ',
    });
  });

  it.each([
    [
      'an empty name',
      { name: ' ', email: 'a@example.com', role: 'member' },
      'name',
      'Enter their name.',
    ],
    [
      'a long name',
      { name: 'x'.repeat(81), email: 'a@example.com', role: 'member' },
      'name',
      'Keep the name to 80 characters or fewer.',
    ],
    [
      'an empty email',
      { name: 'Rosa', email: '', role: 'member' },
      'email',
      'Enter their email address.',
    ],
    [
      'a malformed email',
      { name: 'Rosa', email: 'rosa', role: 'member' },
      'email',
      'Enter an email address like name@example.com.',
    ],
    ['no role', { name: 'Rosa', email: 'a@example.com' }, 'role', 'Choose Admin or Member.'],
  ])('refuses %s in plain English', (_name, input, path, message) => {
    expect(messageFor(inviteStaffBody.safeParse(input), path)).toBe(message);
  });
});

describe('acceptInviteBody', () => {
  it('keeps the password as typed, spaces included', () => {
    expect(acceptInviteBody.parse({ token: 'tok', password: ' twelve chars ' }).password).toBe(
      ' twelve chars ',
    );
  });

  it('asks for at least 12 characters', () => {
    expect(
      messageFor(acceptInviteBody.safeParse({ token: 'tok', password: 'short' }), 'password'),
    ).toBe('Use at least 12 characters.');
  });

  it('refuses a missing token', () => {
    expect(inviteTokenBody.safeParse({ token: '' }).success).toBe(false);
  });
});

describe('staffParams', () => {
  it('needs a UUID', () => {
    expect(staffParams.safeParse({ staffId: 'nope' }).success).toBe(false);
  });

  it('reads an ID in capitals as the same person', () => {
    const staffId = '00000000-0000-4000-8000-0000000000b1';
    expect(staffParams.parse({ staffId: staffId.toUpperCase() })).toEqual({ staffId });
  });
});

describe('changeRoleBody', () => {
  it('takes Member as it is, and Admin with your password', () => {
    expect(changeRoleBody.parse({ role: 'member' })).toEqual({ role: 'member' });
    const admin = { role: 'admin', currentPassword: 'my password' };
    expect(changeRoleBody.parse(admin)).toEqual(admin);
  });

  it('asks for your password to make someone an Admin', () => {
    expect(messageFor(changeRoleBody.safeParse({ role: 'admin' }), 'currentPassword')).toBe(
      'Enter your password.',
    );
  });

  it('refuses any other role in plain English', () => {
    expect(messageFor(changeRoleBody.safeParse({ role: 'owner' }), 'role')).toBe(
      'Choose Admin or Member.',
    );
  });
});

describe('changeNameBody', () => {
  it('trims the name', () => {
    expect(changeNameBody.parse({ name: '  Rosa Ferrer ' })).toEqual({ name: 'Rosa Ferrer' });
  });

  it.each([
    ['an empty name', { name: '  ' }, 'Enter your name.'],
    ['a long name', { name: 'x'.repeat(81) }, 'Keep your name to 80 characters or fewer.'],
    ['no name', {}, 'Enter your name.'],
  ])('refuses %s', (_case, body, message) => {
    expect(messageFor(changeNameBody.safeParse(body), 'name')).toBe(message);
  });
});

describe('changeEmailBody', () => {
  it('trims and lowercases the email', () => {
    expect(changeEmailBody.parse({ email: ' Rosa@Example.COM ', currentPassword: 'pw' })).toEqual({
      email: 'rosa@example.com',
      currentPassword: 'pw',
    });
  });

  it.each([
    ['an empty email', { email: '' }, 'Enter your new email address.'],
    ['a malformed email', { email: 'rosa@' }, 'Enter an email address like name@example.com.'],
  ])('refuses %s', (_case, body, message) => {
    expect(messageFor(changeEmailBody.safeParse(body), 'email')).toBe(message);
  });
});

describe('changeStaffEmailBody (an Admin changes a Member’s email)', () => {
  it('trims and lowercases the email', () => {
    expect(
      changeStaffEmailBody.parse({ email: ' Rosa@Example.COM ', currentPassword: 'pw' }),
    ).toEqual({
      email: 'rosa@example.com',
      currentPassword: 'pw',
    });
  });

  it.each([
    ['an empty email', { email: '' }, 'Enter their new email address.'],
    ['a malformed email', { email: 'rosa@' }, 'Enter an email address like name@example.com.'],
  ])('refuses %s', (_case, body, message) => {
    expect(messageFor(changeStaffEmailBody.safeParse(body), 'email')).toBe(message);
  });
});

describe('formerAdminTargetMessage (someone who was an Admin until recently)', () => {
  it.each([
    ['2026-12-30T12:00:00.000Z', '30 December'],
    // The date in Spain, whatever time zone the server or the browser is in.
    ['2026-12-30T23:30:00.000Z', '31 December'],
    ['2026-07-01T22:30:00.000Z', '2 July'],
  ])('gives the date in Spain (%s)', (until, date) => {
    expect(formerAdminTargetMessage(until)).toBe(
      `They were an Admin until recently, so their email can’t be changed until ${date}. If they’ve lost their inbox, ask Patrick.`,
    );
  });
});

describe('your own password, asked for again', () => {
  it.each([
    ['none', undefined, 'Enter your password.'],
    ['an empty one', '', 'Enter your password.'],
    ['one that’s too long', 'x'.repeat(129), 'Keep the password to 128 characters or fewer.'],
  ])('refuses %s', (_case, currentPassword, message) => {
    for (const schema of [inviteStaffBody, changeEmailBody, changeStaffEmailBody]) {
      expect(messageFor(schema.safeParse({ currentPassword }), 'currentPassword')).toBe(message);
    }
  });

  it('may be left out when reactivating, where only an Admin needs it', () => {
    expect(reactivateBody.parse({})).toEqual({});
    expect(messageFor(reactivateBody.safeParse({ currentPassword: '' }), 'currentPassword')).toBe(
      'Enter your password.',
    );
  });
});

describe('emailChangeTokenBody', () => {
  it('refuses an empty token', () => {
    expect(messageFor(emailChangeTokenBody.safeParse({ token: '' }), 'token')).toBe(
      'That link isn’t complete. Open it again from the email.',
    );
  });
});
