import { describe, expect, it } from 'vitest';
import type { Actor } from './actor';
import { allow, deny } from './decision';
import { canListSharedWithSelf, canRemoveSelfFromThread, isSharedWithActor } from './thread-share';

const member: Actor = { staffId: '00000000-0000-4000-8000-0000000000a1', role: 'member' };
const admin: Actor = { staffId: '00000000-0000-4000-8000-0000000000a2', role: 'admin' };

const channel = (visibility: 'public' | 'private', isMember: boolean, isArchived = false) => ({
  visibility,
  isMember,
  isArchived,
});

describe('isSharedWithActor', () => {
  it('counts a share in a Public channel the actor isn’t in, and only that', () => {
    expect(isSharedWithActor(channel('public', false), { isShared: true })).toBe(true);
    expect(isSharedWithActor(channel('public', false), { isShared: false })).toBe(false);
    expect(isSharedWithActor(channel('public', true), { isShared: true })).toBe(false);
    expect(isSharedWithActor(channel('private', false), { isShared: true })).toBe(false);
  });
});

describe('canListSharedWithSelf', () => {
  it.each([member, admin])('allows anyone', (actor) => {
    expect(canListSharedWithSelf(actor)).toEqual(allow());
  });
});

describe('canRemoveSelfFromThread', () => {
  it('allows anyone who can read the Thread, on their own share', () => {
    expect(canRemoveSelfFromThread(member, channel('public', false))).toEqual(allow());
  });

  it('refuses in an Archived channel, where shares are kept as they are', () => {
    expect(canRemoveSelfFromThread(member, channel('public', false, true))).toEqual(
      deny({
        kind: 'refused',
        message: 'This Channel is archived, so who its Threads are shared with can’t change.',
      }),
    );
  });

  it('hides a Private channel they aren’t in, from Admins too', () => {
    expect(canRemoveSelfFromThread(admin, channel('private', false))).toEqual(
      deny({ kind: 'hidden' }),
    );
  });
});
