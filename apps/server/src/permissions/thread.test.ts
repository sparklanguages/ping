import type { ResolvePolicy } from '@ping/shared';
import { describe, expect, it } from 'vitest';
import type { Actor } from './actor';
import { allow, deny } from './decision';
import {
  canAddInEdit,
  canDeleteThread,
  canEditThread,
  canListThreads,
  canReadThread,
  canResolveThread,
  canStartThread,
  type ResolveAccess,
} from './thread';

const member: Actor = { staffId: '00000000-0000-4000-8000-0000000000a1', role: 'member' };
const admin: Actor = { staffId: '00000000-0000-4000-8000-0000000000a2', role: 'admin' };

const channel = (visibility: 'public' | 'private', isMember: boolean, isArchived = false) => ({
  visibility,
  isMember,
  isArchived,
});

describe('canStartThread', () => {
  it.each([
    ['a member of a Public channel', member, channel('public', true)],
    ['a member of a Private channel', member, channel('private', true)],
    ['a company Admin who is a member', admin, channel('public', true)],
    ['a Member who hasn’t joined a Public channel', member, channel('public', false)],
    ['a company Admin who hasn’t joined a Public channel', admin, channel('public', false)],
  ])('allows %s', (_name, actor, target) => {
    expect(canStartThread(actor, target)).toEqual(allow());
  });

  it.each([
    ['a Member', member],
    ['a company Admin', admin],
  ])('hides a Private channel from %s who is not a member', (_name, actor) => {
    expect(canStartThread(actor, channel('private', false))).toEqual(deny({ kind: 'hidden' }));
  });

  it('refuses everyone in an Archived channel, members included', () => {
    const refusal = deny({
      kind: 'refused',
      message: 'This Channel is archived, so nobody can start Threads in it.',
    });
    expect(canStartThread(member, channel('public', true, true))).toEqual(refusal);
    expect(canStartThread(admin, channel('public', false, true))).toEqual(refusal);
  });
});

const shared = { isShared: true };
const outside = { isShared: false };

describe('canReadThread', () => {
  it.each([
    ['a non-member of a Public channel', member, channel('public', false)],
    ['a member of a Private channel', member, channel('private', true)],
    ['anyone in an Archived Public channel', admin, channel('public', false, true)],
  ])('allows %s', (_name, actor, target) => {
    expect(canReadThread(actor, target, outside)).toEqual(allow());
  });

  it('allows someone outside a Private channel only the Thread shared with them', () => {
    expect(canReadThread(member, channel('private', false), shared)).toEqual(allow());
    expect(canReadThread(member, channel('private', false), outside)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it('hides it from them while the Channel is Archived', () => {
    expect(canReadThread(member, channel('private', false, true), shared)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it('hides a Private channel’s Threads from a company Admin who is not a member', () => {
    expect(canReadThread(admin, channel('private', false), outside)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });
});

describe('canListThreads', () => {
  it('follows seeing the Channel', () => {
    const at = (hasSharedThread: boolean) => ({ ...channel('private', false), hasSharedThread });
    expect(canListThreads(member, at(true))).toEqual(allow());
    expect(canListThreads(admin, at(false))).toEqual(deny({ kind: 'hidden' }));
  });
});

const byMember = { authorId: member.staffId, isShared: false };
const bySomeoneElse = { authorId: '00000000-0000-4000-8000-0000000000b1', isShared: false };
const bySystem = { authorId: null, isShared: false };

describe('canEditThread', () => {
  it.each([
    ['its author', member, byMember, channel('public', true)],
    [
      'a company Admin, someone else’s, in a Public channel',
      admin,
      bySomeoneElse,
      channel('public', false),
    ],
    [
      'a company Admin, someone else’s, in their Private channel',
      admin,
      bySomeoneElse,
      channel('private', true),
    ],
  ])('allows %s', (_name, actor, thread, target) => {
    expect(canEditThread(actor, target, thread)).toEqual(allow());
  });

  it('refuses a member who isn’t the author, Channel admins included', () => {
    expect(canEditThread(member, channel('public', true), bySomeoneElse)).toEqual(
      deny({
        kind: 'refused',
        message: 'Only its author or a company Admin can edit this Thread.',
      }),
    );
  });

  it('hides a Private channel from a company Admin who is not a member', () => {
    expect(canEditThread(admin, channel('private', false), bySomeoneElse)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it('refuses everyone in an Archived channel, the author and Admins included', () => {
    const refusal = deny({
      kind: 'refused',
      message: 'This Channel is archived, so nothing in it can be edited.',
    });
    expect(canEditThread(member, channel('public', true, true), byMember)).toEqual(refusal);
    expect(canEditThread(admin, channel('public', true, true), bySomeoneElse)).toEqual(refusal);
  });

  it('lets a company Admin edit a System thread: Admins edit any Thread', () => {
    expect(canEditThread(admin, channel('public', true), bySystem)).toEqual(allow());
  });

  it('refuses a member editing a System thread: it has no author', () => {
    expect(canEditThread(member, channel('public', true), bySystem)).toEqual(
      deny({
        kind: 'refused',
        message: 'Only its author or a company Admin can edit this Thread.',
      }),
    );
  });
});

describe.each([
  ['canEditThread', canEditThread],
  ['canDeleteThread', canDeleteThread],
])('%s through a share in a Private channel', (_name, decide) => {
  const at = channel('private', false);

  it('allows its author', () => {
    expect(decide(member, at, { ...byMember, ...shared })).toEqual(allow());
  });

  it('refuses a company Admin who isn’t a member: the share brings no Admin power', () => {
    expect(decide(admin, at, { ...bySomeoneElse, ...shared })).toMatchObject({
      allow: false,
      reason: { kind: 'refused' },
    });
  });

  it('hides it from its author once it’s no longer shared', () => {
    expect(decide(member, at, byMember)).toEqual(deny({ kind: 'hidden' }));
  });
});

describe('canResolveThread', () => {
  /** The Thread, shared with the actor or not. */
  const unshared = (thread: { authorId: string | null }) => ({ ...thread, isShared: false });
  const access = (
    resolvePolicy: ResolvePolicy,
    place: 'channelAdmin' | 'member' | 'none',
    visibility: 'public' | 'private' = 'public',
    isArchived = false,
  ) => ({
    visibility,
    isArchived,
    isMember: place !== 'none',
    isChannelAdmin: place === 'channelAdmin',
    resolvePolicy,
  });
  const authorOnly = deny({
    kind: 'refused',
    message: 'Only the Thread’s author or a Channel admin can resolve or reopen it here.',
  });

  describe('when any Channel member may resolve', () => {
    it.each([
      ['its author', member, byMember, 'member'],
      ['another member', member, bySomeoneElse, 'member'],
      ['a Channel admin', member, bySomeoneElse, 'channelAdmin'],
      ['a company Admin who is a member', admin, bySomeoneElse, 'member'],
      ['a member, a System thread', member, bySystem, 'member'],
    ] as const)('allows %s', (_name, actor, thread, place) => {
      expect(canResolveThread(actor, access('any_member', place), unshared(thread))).toEqual(
        allow(),
      );
    });
  });

  describe('when only the author and Channel admins may resolve', () => {
    it.each([
      ['its author', member, byMember, 'member'],
      ['a Channel admin, someone else’s', member, bySomeoneElse, 'channelAdmin'],
      ['a Channel admin, a System thread', member, bySystem, 'channelAdmin'],
    ] as const)('allows %s', (_name, actor, thread, place) => {
      expect(
        canResolveThread(actor, access('author_and_channel_admins', place), unshared(thread)),
      ).toEqual(allow());
    });

    it.each([
      ['another member', member, bySomeoneElse],
      ['a company Admin who is a member: there is no Admin exception', admin, bySomeoneElse],
      ['a member, a System thread: it has no author', member, bySystem],
    ] as const)('refuses %s', (_name, actor, thread) => {
      expect(
        canResolveThread(actor, access('author_and_channel_admins', 'member'), unshared(thread)),
      ).toEqual(authorOnly);
    });
  });

  it('lets a Channel admin resolve a Deactivated Staff member’s Thread: only the author changed', () => {
    // A Deactivated author can't sign in, so the decision sees an ordinary Thread by
    // someone else; nothing about the author's state stops those allowed to resolve.
    expect(
      canResolveThread(
        member,
        access('author_and_channel_admins', 'channelAdmin'),
        unshared(bySomeoneElse),
      ),
    ).toEqual(allow());
    expect(
      canResolveThread(member, access('any_member', 'member'), unshared(bySomeoneElse)),
    ).toEqual(allow());
  });

  it.each([
    ['a Member', member],
    ['a company Admin: there is no Admin exception', admin],
  ])('refuses %s who has not joined a Public channel, saying to join', (_name, actor) => {
    expect(canResolveThread(actor, access('any_member', 'none'), unshared(bySomeoneElse))).toEqual(
      deny({ kind: 'refused', message: 'Join this Channel to resolve or reopen its Threads.' }),
    );
  });

  it('hides a Private channel from a company Admin who is not a member', () => {
    expect(
      canResolveThread(admin, access('any_member', 'none', 'private'), unshared(bySomeoneElse)),
    ).toEqual(deny({ kind: 'hidden' }));
  });

  it('refuses everyone in an Archived channel, the author and Channel admins included', () => {
    const refusal = deny({
      kind: 'refused',
      message: 'This Channel is archived, so nobody can resolve or reopen its Threads.',
    });
    expect(
      canResolveThread(member, access('any_member', 'member', 'public', true), unshared(byMember)),
    ).toEqual(refusal);
    expect(
      canResolveThread(
        member,
        access('any_member', 'channelAdmin', 'public', true),
        unshared(byMember),
      ),
    ).toEqual(refusal);
  });
});

describe('canResolveThread on a Shared Thread', () => {
  const access = (overrides: Partial<ResolveAccess> = {}): ResolveAccess => ({
    visibility: 'public',
    isArchived: false,
    isMember: false,
    isChannelAdmin: false,
    resolvePolicy: 'author_and_channel_admins',
    ...overrides,
  });
  const sharedThread = { ...bySomeoneElse, isShared: true };

  it.each(['any_member', 'author_and_channel_admins'] as const)(
    'allows someone it’s shared with, whatever the setting (%s), in a Private channel too',
    (resolvePolicy) => {
      for (const visibility of ['public', 'private'] as const) {
        const at = access({ resolvePolicy, visibility });
        expect(canResolveThread(member, at, sharedThread)).toEqual(allow());
      }
    },
  );

  it('refuses its author once they removed themself: authors get no rule of their own', () => {
    expect(canResolveThread(member, access(), { ...byMember, isShared: false })).toEqual(
      deny({ kind: 'refused', message: 'Join this Channel to resolve or reopen its Threads.' }),
    );
  });

  it('holds a member to the Channel’s setting, even with a share from before they joined', () => {
    expect(canResolveThread(member, access({ isMember: true }), sharedThread)).toMatchObject({
      allow: false,
    });
  });

  it('gives nothing in an Archived channel, and hides a Private one', () => {
    expect(canResolveThread(member, access({ isArchived: true }), sharedThread)).toMatchObject({
      allow: false,
      reason: { kind: 'refused' },
    });
    expect(
      canResolveThread(member, access({ visibility: 'private', isArchived: true }), sharedThread),
    ).toEqual(deny({ kind: 'hidden' }));
  });
});

describe('canDeleteThread', () => {
  it.each([
    ['its author', member, byMember, channel('public', true)],
    ['a company Admin, someone else’s', admin, bySomeoneElse, channel('public', false)],
    [
      'a company Admin in an Archived channel',
      admin,
      bySomeoneElse,
      channel('public', false, true),
    ],
    ['a company Admin, a System thread', admin, bySystem, channel('public', true)],
  ])('allows %s', (_name, actor, thread, target) => {
    expect(canDeleteThread(actor, target, thread)).toEqual(allow());
  });

  it('refuses a member who isn’t the author', () => {
    expect(canDeleteThread(member, channel('public', true), bySomeoneElse)).toEqual(
      deny({
        kind: 'refused',
        message: 'Only its author or a company Admin can delete this Thread.',
      }),
    );
  });

  it('refuses the author in an Archived channel: only company Admins delete there', () => {
    expect(canDeleteThread(member, channel('public', true, true), byMember)).toEqual(
      deny({
        kind: 'refused',
        message: 'This Channel is archived, so only a company Admin can delete in it.',
      }),
    );
  });

  it('hides a Private channel from a company Admin who is not a member', () => {
    expect(canDeleteThread(admin, channel('private', false), bySomeoneElse)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });
});

// From "Lock Resolved threads" (#242).
describe('canAddInEdit', () => {
  it.each([
    ['new Mentions and Attachments on an open Thread', false, { mentions: 1, attachments: 2 }],
    ['an edit to the text alone on a Resolved thread', true, { mentions: 0, attachments: 0 }],
  ])('allows %s', (_name, isResolved, added) => {
    expect(canAddInEdit({ isResolved }, added)).toEqual(allow());
  });

  it.each([
    [
      'a new Mention',
      { mentions: 1, attachments: 0 },
      'This Thread is Resolved, so an edit can’t add a Mention. Remove it, or reopen the Thread first.',
    ],
    [
      'a new Attachment',
      { mentions: 0, attachments: 1 },
      'This Thread is Resolved, so an edit can’t add an Attachment. Remove it, or reopen the Thread first.',
    ],
  ])('refuses %s on a Resolved thread', (_name, added, message) => {
    expect(canAddInEdit({ isResolved: true }, added)).toEqual(deny({ kind: 'refused', message }));
  });
});
