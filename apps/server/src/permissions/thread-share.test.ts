import { describe, expect, it } from 'vitest';
import type { Actor } from './actor';
import { allow, deny } from './decision';
import {
  canAddSelfToThread,
  canAddToThread,
  canListSharedWithSelf,
  canRemoveSelfFromThread,
  canShareThread,
  canUnshareThread,
  isSharedWithActor,
} from './thread-share';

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

const outside = { isShared: false };
const shared = { isShared: true };
const refusal = (decision: ReturnType<typeof canShareThread>) =>
  decision.allow ? 'allowed' : decision.reason.kind;

describe('canAddSelfToThread', () => {
  it('allows anyone in a Public channel, and nobody in a Private or Archived one', () => {
    expect(canAddSelfToThread(member, channel('public', false))).toEqual(allow());
    expect(refusal(canAddSelfToThread(member, channel('public', false, true)))).toBe('refused');
    expect(refusal(canAddSelfToThread(member, channel('private', true)))).toBe('refused');
    expect(refusal(canAddSelfToThread(admin, channel('private', false)))).toBe('hidden');
  });
});

describe('canShareThread', () => {
  it('allows members and anyone it’s shared with', () => {
    expect(canShareThread(member, channel('public', true), outside)).toEqual(allow());
    expect(canShareThread(member, channel('public', false), shared)).toEqual(allow());
  });

  it.each([member, admin])('refuses anyone else, Admins included', (actor) => {
    expect(refusal(canShareThread(actor, channel('public', false), outside))).toBe('refused');
  });

  it('refuses in a Private or an Archived channel', () => {
    expect(refusal(canShareThread(member, channel('private', true), outside))).toBe('refused');
    expect(refusal(canShareThread(member, channel('public', true, true), outside))).toBe('refused');
  });

  it('adds only active Staff members', () => {
    const inChannel = channel('public', true);
    expect(canAddToThread(member, inChannel, outside, { isActiveStaff: true })).toEqual(allow());
    expect(refusal(canAddToThread(member, inChannel, outside, { isActiveStaff: false }))).toBe(
      'refused',
    );
  });
});

describe('canUnshareThread', () => {
  const other = '00000000-0000-4000-8000-0000000000b1';
  const share = { staffId: other, sharedBy: other, threadAuthorId: other };
  const at = (isChannelAdmin: boolean, isArchived = false) => ({
    ...channel('public', true, isArchived),
    isChannelAdmin,
  });

  it.each([
    ['the person themself', { staffId: member.staffId }],
    ['who added them', { sharedBy: member.staffId }],
    ['who started the Thread', { threadAuthorId: member.staffId }],
  ])('allows %s', (_who, change) => {
    expect(canUnshareThread(member, at(false), { ...share, ...change })).toEqual(allow());
  });

  it('allows Channel admins and company Admins, and no other member', () => {
    expect(canUnshareThread(member, at(true), share)).toEqual(allow());
    expect(canUnshareThread(admin, at(false), share)).toEqual(allow());
    expect(refusal(canUnshareThread(member, at(false), share))).toBe('refused');
  });

  it('refuses everyone in an Archived channel', () => {
    expect(refusal(canUnshareThread(admin, at(true, true), share))).toBe('refused');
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
