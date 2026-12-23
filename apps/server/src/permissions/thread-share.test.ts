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
  it.each(['public', 'private'] as const)(
    'counts a share in a %s channel the actor isn’t in',
    (visibility) => {
      expect(isSharedWithActor(channel(visibility, false), { isShared: true })).toBe(true);
      expect(isSharedWithActor(channel(visibility, false), { isShared: false })).toBe(false);
      expect(isSharedWithActor(channel(visibility, true), { isShared: true })).toBe(false);
    },
  );

  it('doesn’t count one in a Private channel while it’s Archived', () => {
    expect(isSharedWithActor(channel('private', false, true), { isShared: true })).toBe(false);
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
  it('allows anyone in a Public channel, and nobody in an Archived one', () => {
    expect(canAddSelfToThread(member, channel('public', false), outside)).toEqual(allow());
    expect(refusal(canAddSelfToThread(member, channel('public', false, true), outside))).toBe(
      'refused',
    );
  });

  it('never lets anyone into a Private channel, Admins included', () => {
    for (const actor of [member, admin]) {
      expect(refusal(canAddSelfToThread(actor, channel('private', false), outside))).toBe('hidden');
    }
  });
});

describe('canShareThread', () => {
  it('allows members and anyone it’s shared with', () => {
    for (const visibility of ['public', 'private'] as const) {
      expect(canShareThread(member, channel(visibility, true), outside)).toEqual(allow());
      expect(canShareThread(member, channel(visibility, false), shared)).toEqual(allow());
    }
  });

  it.each([member, admin])('refuses anyone else, Admins included', (actor) => {
    expect(refusal(canShareThread(actor, channel('public', false), outside))).toBe('refused');
  });

  it('hides a Private channel’s Thread from anyone else, Admins included', () => {
    for (const actor of [member, admin]) {
      expect(refusal(canShareThread(actor, channel('private', false), outside))).toBe('hidden');
    }
  });

  it('refuses in an Archived channel', () => {
    expect(refusal(canShareThread(member, channel('private', true, true), outside))).toBe(
      'refused',
    );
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
  const share = { staffId: other, sharedBy: other, threadAuthorId: other, isShared: false };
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

describe('canUnshareThread through a share in a Private channel', () => {
  const other = '00000000-0000-4000-8000-0000000000b1';
  const sharee = { ...channel('private', false), isChannelAdmin: false };
  const share = { staffId: other, sharedBy: other, threadAuthorId: other, isShared: true };

  it('allows themself and those they added', () => {
    expect(canUnshareThread(member, sharee, { ...share, staffId: member.staffId })).toEqual(
      allow(),
    );
    expect(canUnshareThread(member, sharee, { ...share, sharedBy: member.staffId })).toEqual(
      allow(),
    );
  });

  it('refuses a company Admin anyone else, and hides it once they aren’t in the Thread', () => {
    expect(refusal(canUnshareThread(admin, sharee, share))).toBe('refused');
    expect(refusal(canUnshareThread(admin, sharee, { ...share, isShared: false }))).toBe('hidden');
  });
});

describe('canRemoveSelfFromThread', () => {
  it('allows anyone who can read the Thread, on their own share', () => {
    expect(canRemoveSelfFromThread(member, channel('public', false), outside)).toEqual(allow());
    expect(canRemoveSelfFromThread(member, channel('private', false), shared)).toEqual(allow());
  });

  it('refuses in an Archived channel, where shares are kept as they are', () => {
    expect(canRemoveSelfFromThread(member, channel('public', false, true), shared)).toEqual(
      deny({
        kind: 'refused',
        message: 'This Channel is archived, so who its Threads are shared with can’t change.',
      }),
    );
  });

  it('hides a Private channel they aren’t in, from Admins too', () => {
    expect(canRemoveSelfFromThread(admin, channel('private', false), outside)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });
});
