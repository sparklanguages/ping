import { SPARK_IS_PUBLIC_MESSAGE } from '@ping/shared';
import { describe, expect, it } from 'vitest';
import { ForbiddenError, NotFoundError } from '../lib/errors';
import type { Actor } from './actor';
import {
  ARCHIVE_REFUSED_MESSAGE,
  canAddChannelMember,
  canArchiveChannel,
  canBrowseChannels,
  canChangeChannelSettings,
  canCreateChannel,
  canDeleteChannel,
  canJoinChannel,
  canLeaveChannel,
  canListOwnChannels,
  canListPrivateChannels,
  canReadChannel,
  canRemoveChannelMember,
  canSeeChannel,
  canSetChannelAdmin,
  canUnarchiveChannel,
  canViewPrivateChannel,
  channelActions,
  channelMemberActions,
  isAdminInChannel,
  LAST_CHANNEL_ADMIN_MESSAGE,
  needsCompanyAdminPower,
  ONLY_ADMINS_CHOOSE_SPARK_MESSAGE,
  ONLY_MEMBER_ARCHIVED_MESSAGE,
  ONLY_MEMBER_MESSAGE,
  PRIVATE_STAYS_PRIVATE_MESSAGE,
  requireCanCreateChannel,
  requireCanSeeChannel,
} from './channel';
import { allow, deny, requireAllowed } from './decision';

const member: Actor = { staffId: '00000000-0000-4000-8000-0000000000a1', role: 'member' };
const admin: Actor = { staffId: '00000000-0000-4000-8000-0000000000a2', role: 'admin' };

const publicChannel = { visibility: 'public' as const, isMember: false, isArchived: false };
const privateChannel = { visibility: 'private' as const, isMember: false, isArchived: false };
const privateAsMember = { visibility: 'private' as const, isMember: true, isArchived: false };

describe('canCreateChannel', () => {
  it.each([
    ['a Member', member, {}],
    ['a Member saying it isn’t a Spark channel', member, { isSparkChannel: false }],
    ['a company Admin', admin, {}],
    ['a company Admin choosing a Spark channel', admin, { isSparkChannel: true }],
  ])('allows %s', (_name, actor, input) => {
    expect(canCreateChannel(actor, input)).toEqual(allow());
  });

  it('refuses a Member a Spark channel', () => {
    expect(canCreateChannel(member, { isSparkChannel: true })).toEqual(
      deny({ kind: 'refused', message: ONLY_ADMINS_CHOOSE_SPARK_MESSAGE }),
    );
  });
});

describe('canListOwnChannels', () => {
  it.each([
    ['a Member', member],
    ['a company Admin', admin],
  ])('allows %s', (_name, actor) => {
    expect(canListOwnChannels(actor)).toEqual(allow());
  });
});

describe('canReadChannel', () => {
  it.each([
    ['a Member, in a Public channel', member, publicChannel],
    ['a company Admin, in a Public channel', admin, publicChannel],
    ['a member of a Private channel', member, privateAsMember],
    ['a company Admin who is a member of a Private channel', admin, privateAsMember],
  ])('allows %s', (_name, actor, channel) => {
    expect(canReadChannel(actor, channel)).toEqual(allow());
  });

  it.each([
    ['a Member', member],
    ['a company Admin: there is no Admin exception', admin],
  ])('hides a Private channel from %s who is not a member', (_name, actor) => {
    expect(canReadChannel(actor, privateChannel)).toEqual(deny({ kind: 'hidden' }));
  });
});

describe('canSeeChannel', () => {
  const withShare = { ...privateChannel, hasSharedThread: true };

  it('allows anyone who can read it, Archived or not', () => {
    for (const channel of [publicChannel, privateAsMember]) {
      for (const isArchived of [false, true]) {
        expect(canSeeChannel(member, { ...channel, isArchived, hasSharedThread: false })).toEqual(
          allow(),
        );
      }
    }
  });

  it('allows someone with a Thread shared with them in a Private channel, unless Archived', () => {
    expect(canSeeChannel(member, withShare)).toEqual(allow());
    expect(canSeeChannel(member, { ...withShare, isArchived: true })).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it('hides a Private channel from everyone else, Admins included', () => {
    expect(canSeeChannel(admin, { ...privateChannel, hasSharedThread: false })).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it('gives none of what reading the Channel does', () => {
    expect(canReadChannel(member, withShare)).toEqual(deny({ kind: 'hidden' }));
    expect(isAdminInChannel(admin, withShare)).toBe(false);
    expect(isAdminInChannel(admin, publicChannel)).toBe(true);
    expect(isAdminInChannel(member, publicChannel)).toBe(false);
  });
});

describe('canBrowseChannels', () => {
  it.each([
    ['a Member', member],
    ['a company Admin', admin],
  ])('allows %s', (_name, actor) => {
    expect(canBrowseChannels(actor)).toEqual(allow());
  });
});

describe('canJoinChannel', () => {
  const live = { isArchived: false };

  it.each([
    ['a Member', member],
    ['a company Admin', admin],
  ])('lets %s join a Public channel', (_name, actor) => {
    expect(canJoinChannel(actor, { ...publicChannel, ...live })).toEqual(allow());
  });

  it('lets a member join a Public channel again, which changes nothing', () => {
    expect(canJoinChannel(member, { ...publicChannel, ...live, isMember: true })).toEqual(allow());
  });

  it.each([
    ['a Member', member],
    ['a company Admin: there is no Admin exception', admin],
  ])('hides a Private channel from %s who is not a member', (_name, actor) => {
    expect(canJoinChannel(actor, { ...privateChannel, ...live })).toEqual(deny({ kind: 'hidden' }));
  });

  it('refuses joining a Private channel the actor is already in: only Public ones can be joined', () => {
    expect(canJoinChannel(member, { ...privateAsMember, ...live })).toEqual(
      deny({
        kind: 'refused',
        message: 'Only Public channels can be joined. A Channel admin adds people to this one.',
      }),
    );
  });

  it('refuses joining an Archived channel', () => {
    expect(canJoinChannel(member, { ...publicChannel, isArchived: true })).toEqual(
      deny({
        kind: 'refused',
        message: 'This Channel is archived, so nobody can join it.',
      }),
    );
  });
});

describe('canLeaveChannel', () => {
  const plainMember = { isMember: true, isChannelAdmin: false };
  const channelAdmin = { isMember: true, isChannelAdmin: true };
  const nobodyElse = { otherActiveChannelAdmins: 0, otherActiveMembers: 0 };

  it.each([
    ['a plain member of a Public channel', { ...publicChannel, ...plainMember, ...nobodyElse }],
    ['a plain member of a Private channel', { ...privateAsMember, ...plainMember, ...nobodyElse }],
    [
      'a Channel admin when another active Channel admin stays',
      { ...publicChannel, ...channelAdmin, otherActiveChannelAdmins: 1, otherActiveMembers: 1 },
    ],
  ])('allows %s', (_name, channel) => {
    expect(canLeaveChannel(member, channel)).toEqual(allow());
  });

  it('stops the last active Channel admin while other members stay', () => {
    expect(
      canLeaveChannel(member, {
        ...publicChannel,
        ...channelAdmin,
        otherActiveChannelAdmins: 0,
        otherActiveMembers: 2,
      }),
    ).toEqual(deny({ kind: 'refused', message: LAST_CHANNEL_ADMIN_MESSAGE }));
    expect(LAST_CHANNEL_ADMIN_MESSAGE).toBe(
      'You’re the last Channel admin here. Make another member Channel admin before you leave.',
    );
  });

  it('stops the only member of an Archived channel without telling them to archive it', () => {
    expect(
      canLeaveChannel(member, {
        ...publicChannel,
        ...channelAdmin,
        ...nobodyElse,
        isArchived: true,
      }),
    ).toEqual(deny({ kind: 'refused', message: ONLY_MEMBER_ARCHIVED_MESSAGE }));
    expect(ONLY_MEMBER_ARCHIVED_MESSAGE).toBe(
      'You’re the only member of this Channel. Add someone and make them Channel admin, then leave.',
    );
  });

  it('stops the only member, and says to archive the Channel or hand it over', () => {
    expect(canLeaveChannel(admin, { ...privateAsMember, ...channelAdmin, ...nobodyElse })).toEqual(
      deny({ kind: 'refused', message: ONLY_MEMBER_MESSAGE }),
    );
    expect(ONLY_MEMBER_MESSAGE).toBe(
      'You’re the only member of this Channel. Archive it instead, or add someone, make them Channel admin, then leave.',
    );
  });

  it('refuses leaving a Public channel the actor is not a member of', () => {
    expect(
      canLeaveChannel(member, {
        ...publicChannel,
        isChannelAdmin: false,
        otherActiveChannelAdmins: 1,
        otherActiveMembers: 1,
      }),
    ).toEqual(
      deny({
        kind: 'refused',
        message: 'You’re not a member of this Channel, so there’s nothing to leave.',
      }),
    );
  });

  it.each([
    ['a Member', member],
    ['a company Admin', admin],
  ])('hides a Private channel from %s who is not a member', (_name, actor) => {
    expect(
      canLeaveChannel(actor, {
        ...privateChannel,
        isChannelAdmin: false,
        otherActiveChannelAdmins: 1,
        otherActiveMembers: 1,
      }),
    ).toEqual(deny({ kind: 'hidden' }));
  });
});

// Members and Channel admins (#37). `place` builds the actor's place in a Channel.
const place = (
  visibility: 'public' | 'private',
  role: 'channelAdmin' | 'member' | null,
  isArchived = false,
) => ({
  visibility,
  isMember: role !== null,
  isChannelAdmin: role === 'channelAdmin',
  isArchived,
});
const ARCHIVED = 'This Channel is archived, so its members can’t change. Unarchive it first.';
const activeStaff = { isActiveStaff: true };

describe('canAddChannelMember', () => {
  it.each([
    ['a plain member of a Public channel', member, place('public', 'member')],
    ['a Channel admin of a Public channel', member, place('public', 'channelAdmin')],
    ['a Channel admin of a Private channel', member, place('private', 'channelAdmin')],
  ])('allows %s', (_name, actor, channel) => {
    expect(canAddChannelMember(actor, channel, activeStaff)).toEqual(allow());
  });

  it.each([
    ['a Member', member],
    ['a company Admin: there is no Admin exception', admin],
  ])('refuses %s who has not joined the Public channel', (_name, actor) => {
    expect(canAddChannelMember(actor, place('public', null), activeStaff)).toEqual(
      deny({ kind: 'refused', message: 'Join this Channel before you add people to it.' }),
    );
  });

  it.each([
    ['a plain member', member],
    ['a company Admin who is a plain member', admin],
  ])('refuses %s of a Private channel', (_name, actor) => {
    expect(canAddChannelMember(actor, place('private', 'member'), activeStaff)).toEqual(
      deny({ kind: 'refused', message: 'Only Channel admins add people to a Private channel.' }),
    );
  });

  it('hides a Private channel from a company Admin who is not a member', () => {
    expect(canAddChannelMember(admin, place('private', null), activeStaff)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it('refuses everyone in an Archived channel', () => {
    expect(canAddChannelMember(member, place('public', 'channelAdmin', true), activeStaff)).toEqual(
      deny({ kind: 'refused', message: ARCHIVED }),
    );
  });

  it('refuses adding someone who is not an active Staff member', () => {
    expect(
      canAddChannelMember(member, place('public', 'channelAdmin'), { isActiveStaff: false }),
    ).toEqual(
      deny({
        kind: 'refused',
        message: 'Only active Staff members can be added. Invited and Deactivated people can’t.',
      }),
    );
  });
});

describe('canRemoveChannelMember', () => {
  const someoneElse = { staffId: '00000000-0000-4000-8000-0000000000b1', isMember: true };

  it.each([
    ['a Public channel', place('public', 'channelAdmin')],
    ['a Private channel', place('private', 'channelAdmin')],
  ])('allows a Channel admin of %s', (_name, channel) => {
    expect(canRemoveChannelMember(member, channel, someoneElse)).toEqual(allow());
  });

  it.each([
    ['a plain member', member, place('public', 'member')],
    ['a company Admin who is not a member', admin, place('public', null)],
    ['a company Admin who is a plain member', admin, place('private', 'member')],
  ])('refuses %s', (_name, actor, channel) => {
    expect(canRemoveChannelMember(actor, channel, someoneElse)).toEqual(
      deny({ kind: 'refused', message: 'Only Channel admins remove members.' }),
    );
  });

  it('hides a Private channel from a company Admin who is not a member', () => {
    expect(canRemoveChannelMember(admin, place('private', null), someoneElse)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it('refuses everyone in an Archived channel', () => {
    expect(
      canRemoveChannelMember(member, place('public', 'channelAdmin', true), someoneElse),
    ).toEqual(deny({ kind: 'refused', message: ARCHIVED }));
  });

  it('sends a Channel admin removing themself to Leave, which keeps the last Channel admin', () => {
    expect(
      canRemoveChannelMember(member, place('public', 'channelAdmin'), {
        staffId: member.staffId,
        isMember: true,
      }),
    ).toEqual(deny({ kind: 'refused', message: 'To leave this Channel yourself, use Leave.' }));
  });

  it('refuses removing someone who is not a member', () => {
    expect(
      canRemoveChannelMember(member, place('public', 'channelAdmin'), {
        ...someoneElse,
        isMember: false,
      }),
    ).toEqual(deny({ kind: 'refused', message: 'They’re not a member of this Channel.' }));
  });
});

describe('canSetChannelAdmin', () => {
  const memberTarget = {
    staffId: '00000000-0000-4000-8000-0000000000b1',
    isActiveStaff: true,
    isMember: true,
    isChannelAdmin: false,
    otherActiveChannelAdmins: 1,
  };
  const nonMemberTarget = { ...memberTarget, isMember: false };
  const channelAdminTarget = { ...memberTarget, isChannelAdmin: true };

  it.each([
    ['a Channel admin of a Public channel', member, place('public', 'channelAdmin')],
    ['a Channel admin of a Private channel', member, place('private', 'channelAdmin')],
    ['a company Admin who is not a member of a Public channel', admin, place('public', null)],
    ['a company Admin who is a plain member of a Public channel', admin, place('public', 'member')],
  ])('lets %s appoint a member and remove the role', (_name, actor, channel) => {
    expect(canSetChannelAdmin(actor, channel, memberTarget, true)).toEqual(allow());
    expect(canSetChannelAdmin(actor, channel, channelAdminTarget, false)).toEqual(allow());
  });

  it('lets a company Admin appoint someone who is not a member of a Public channel, themself included', () => {
    expect(canSetChannelAdmin(admin, place('public', null), nonMemberTarget, true)).toEqual(
      allow(),
    );
    expect(
      canSetChannelAdmin(
        admin,
        place('public', null),
        { ...nonMemberTarget, staffId: admin.staffId },
        true,
      ),
    ).toEqual(allow());
  });

  it('asks a Channel admin to add someone before appointing them', () => {
    expect(
      canSetChannelAdmin(member, place('private', 'channelAdmin'), nonMemberTarget, true),
    ).toEqual(
      deny({
        kind: 'refused',
        message: 'Add them to the Channel before you make them Channel admin.',
      }),
    );
  });

  it.each([
    ['a plain member of a Public channel', member, place('public', 'member')],
    ['a Member who is not in a Public channel', member, place('public', null)],
    [
      'a company Admin who is a plain member of a Private channel',
      admin,
      place('private', 'member'),
    ],
  ])('refuses %s', (_name, actor, channel) => {
    expect(canSetChannelAdmin(actor, channel, memberTarget, true)).toEqual(
      deny({ kind: 'refused', message: 'Only Channel admins appoint or remove Channel admins.' }),
    );
  });

  it.each([
    ['outside a Private channel', place('private', null)],
    ['outside an Archived Private channel', place('private', null, true)],
    ['a plain member of a Private channel', place('private', 'member')],
  ])('lets a company Admin %s appoint themself', (_name, channel) => {
    const self = { ...nonMemberTarget, staffId: admin.staffId };
    expect(canSetChannelAdmin(admin, channel, self, true)).toEqual(allow());
  });

  it('hides a Private channel from a Member appointing themself', () => {
    const self = { ...nonMemberTarget, staffId: member.staffId };
    expect(canSetChannelAdmin(member, place('private', null), self, true)).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it('hides a Private channel from an outside company Admin changing anyone else, or stepping down', () => {
    const channel = place('private', null);
    const self = { ...nonMemberTarget, staffId: admin.staffId };
    expect(canSetChannelAdmin(admin, channel, memberTarget, true)).toEqual(
      deny({ kind: 'hidden' }),
    );
    expect(canSetChannelAdmin(admin, channel, self, false)).toEqual(deny({ kind: 'hidden' }));
  });

  it('refuses everyone in an Archived channel, company Admins included', () => {
    expect(
      canSetChannelAdmin(admin, place('public', 'channelAdmin', true), memberTarget, true),
    ).toEqual(deny({ kind: 'refused', message: ARCHIVED }));
  });

  it('refuses appointing someone who is not an active Staff member', () => {
    expect(
      canSetChannelAdmin(
        member,
        place('public', 'channelAdmin'),
        { ...memberTarget, isActiveStaff: false },
        true,
      ),
    ).toEqual(
      deny({ kind: 'refused', message: 'Only active Staff members can be Channel admins.' }),
    );
  });

  it('keeps at least one active Channel admin, company Admins included', () => {
    const last = { ...channelAdminTarget, staffId: admin.staffId, otherActiveChannelAdmins: 0 };
    expect(canSetChannelAdmin(admin, place('public', 'channelAdmin'), last, false)).toEqual(
      deny({
        kind: 'refused',
        message: 'A Channel needs an active Channel admin. Make someone else Channel admin first.',
      }),
    );
  });

  it('refuses removing the role from someone who is not a member', () => {
    expect(
      canSetChannelAdmin(member, place('public', 'channelAdmin'), nonMemberTarget, false),
    ).toEqual(deny({ kind: 'refused', message: 'They’re not a member of this Channel.' }));
  });
});

describe('needsCompanyAdminPower', () => {
  it('uses the ordinary policy for a Channel admin changing a member', () => {
    expect(needsCompanyAdminPower(place('public', 'channelAdmin'), { isMember: true })).toBe(false);
  });

  it.each([
    ['a company Admin who is not Channel admin', place('public', 'member'), true],
    ['someone outside the Channel', place('public', 'channelAdmin'), false],
  ])('takes the company Admin power for %s', (_name, channel, isMember) => {
    expect(needsCompanyAdminPower(channel, { isMember })).toBe(true);
  });
});

describe('channelMemberActions', () => {
  it.each([
    ['a plain member of a Public channel', member, place('public', 'member'), [true, false, false]],
    ['a Channel admin', member, place('private', 'channelAdmin'), [true, true, true]],
    [
      'a plain member of a Private channel',
      member,
      place('private', 'member'),
      [false, false, false],
    ],
    [
      'a company Admin who is not in a Public channel',
      admin,
      place('public', null),
      [false, false, true],
    ],
    [
      'a company Admin who is a plain member of a Private channel',
      admin,
      place('private', 'member'),
      [false, false, false],
    ],
    [
      'a Channel admin of an Archived channel',
      admin,
      place('public', 'channelAdmin', true),
      [false, false, false],
    ],
  ])(
    'shows %s only the controls the server allows',
    (_name, actor, channel, [add, remove, setChannelAdmin]) => {
      expect(channelMemberActions(actor, channel)).toMatchObject({ add, remove, setChannelAdmin });
    },
  );
});

describe('channelMemberActions, Make me Channel admin', () => {
  it.each([
    ['a company Admin outside a Private channel', admin, place('private', null), true],
    ['a company Admin outside an Archived Private one', admin, place('private', null, true), true],
    ['a company Admin who is a plain member', admin, place('private', 'member'), true],
    ['a company Admin outside a Public channel', admin, place('public', null), true],
    ['a company Admin outside an Archived Public one', admin, place('public', null, true), false],
    ['a company Admin who is Channel admin', admin, place('private', 'channelAdmin'), false],
    ['a Member who is Channel admin', member, place('public', 'channelAdmin'), false],
    ['a plain member', member, place('private', 'member'), false],
  ])('%s', (_name, actor, channel, expected) => {
    expect(channelMemberActions(actor, channel).makeSelfChannelAdmin).toBe(expected);
  });
});

describe('the Admin view', () => {
  it('lets only a company Admin who is outside a Private channel view it', () => {
    expect(canViewPrivateChannel(admin, privateChannel)).toEqual(allow());
    for (const [actor, channel] of [
      [member, privateChannel],
      [admin, privateAsMember],
      [admin, publicChannel],
    ] as const) {
      expect(canViewPrivateChannel(actor, channel)).toEqual(deny({ kind: 'hidden' }));
    }
  });

  it('isn’t reading the Channel, so an Admin gets nothing else there', () => {
    expect(canReadChannel(admin, privateChannel)).toEqual(deny({ kind: 'hidden' }));
    expect(isAdminInChannel(admin, privateChannel)).toBe(false);
  });

  it('lets only company Admins list every Private channel', () => {
    expect(canListPrivateChannels(admin)).toEqual(allow());
    expect(canListPrivateChannels(member)).toEqual(
      deny({ kind: 'refused', message: 'Only Admins can see every Private channel.' }),
    );
  });
});

describe('the require helpers', () => {
  it('return quietly on allow', () => {
    expect(() => requireCanCreateChannel(member, {})).not.toThrow();
    expect(() =>
      requireCanSeeChannel(member, { ...publicChannel, hasSharedThread: false }),
    ).not.toThrow();
  });

  it('throw NotFoundError for a Channel the actor cannot see, so it answers 404', () => {
    expect(() =>
      requireCanSeeChannel(admin, { ...privateChannel, hasSharedThread: false }),
    ).toThrow(NotFoundError);
  });

  it('throw ForbiddenError, with the message the UI shows, for a visible refusal', () => {
    const decision = deny({ kind: 'refused', message: 'Only Channel admins can do that.' });
    expect(() => requireAllowed(decision)).toThrow(
      new ForbiddenError('Only Channel admins can do that.'),
    );
  });
});

// Channel settings and visibility (#42).
describe('canChangeChannelSettings', () => {
  const settings = (overrides: Partial<Parameters<typeof canChangeChannelSettings>[1]> = {}) => ({
    visibility: 'public' as const,
    isMember: true,
    isChannelAdmin: true,
    isArchived: false,
    ...overrides,
  });

  it.each([
    ['a Channel admin of a Public channel', member, settings(), {}],
    [
      'a Channel admin turning a Public channel Private',
      member,
      settings(),
      { visibility: 'private' as const },
    ],
    ['a Channel admin of a Private channel', member, settings({ visibility: 'private' }), {}],
    ['a company Admin who is Channel admin', admin, settings(), {}],
    [
      'a Channel admin asking for a Private channel to stay Private',
      member,
      settings({ visibility: 'private' }),
      { visibility: 'private' as const },
    ],
  ])('allows %s', (_name, actor, channel, change) => {
    expect(canChangeChannelSettings(actor, channel, change)).toEqual(allow());
  });

  it.each([
    ['a Member', member],
    ['a company Admin', admin],
  ])('hides a Private channel from %s who isn’t in it', (_name, actor) => {
    const channel = settings({ visibility: 'private', isMember: false, isChannelAdmin: false });
    expect(canChangeChannelSettings(actor, channel, {})).toEqual(deny({ kind: 'hidden' }));
  });

  it.each([
    ['a plain member', member, settings({ isChannelAdmin: false })],
    ['a non-member', member, settings({ isMember: false, isChannelAdmin: false })],
    ['a company Admin who isn’t Channel admin', admin, settings({ isChannelAdmin: false })],
  ])('refuses %s', (_name, actor, channel) => {
    expect(canChangeChannelSettings(actor, channel, {})).toEqual(
      deny({ kind: 'refused', message: 'Only Channel admins change this Channel’s settings.' }),
    );
  });

  it.each([
    ['its Channel admin', member, settings({ visibility: 'private' })],
    ['a company Admin who is Channel admin', admin, settings({ visibility: 'private' })],
    ['a plain member', member, settings({ visibility: 'private', isChannelAdmin: false })],
  ])('never lets %s make a Private channel Public', (_name, actor, channel) => {
    expect(canChangeChannelSettings(actor, channel, { visibility: 'public' })).toEqual(
      deny({ kind: 'refused', message: PRIVATE_STAYS_PRIVATE_MESSAGE }),
    );
  });

  it('refuses every change in an Archived channel, even from its Channel admin', () => {
    expect(canChangeChannelSettings(member, settings({ isArchived: true }), {})).toEqual(
      deny({
        kind: 'refused',
        message: 'This Channel is archived, so its settings can’t change. Unarchive it first.',
      }),
    );
  });
});

// Spark channels (#277): the one setting Admins choose, and only Admins.
describe('canChangeChannelSettings, for Spark channels', () => {
  const outsider = {
    visibility: 'public' as const,
    isMember: false,
    isChannelAdmin: false,
    isArchived: false,
  };
  const channelAdmin = { ...outsider, isMember: true, isChannelAdmin: true };

  it.each([
    ['a company Admin who isn’t in the Channel', admin, outsider],
    ['a company Admin who is a plain member', admin, { ...outsider, isMember: true }],
    ['a company Admin who is its Channel admin', admin, channelAdmin],
  ])('allows %s, both ways', (_name, actor, channel) => {
    for (const isSparkChannel of [true, false])
      expect(canChangeChannelSettings(actor, channel, { isSparkChannel })).toEqual(allow());
  });

  it.each([
    ['a non-member', outsider],
    ['a plain member', { ...outsider, isMember: true }],
    ['its Channel admin', channelAdmin],
  ])('refuses %s who isn’t an Admin', (_name, channel) => {
    for (const change of [
      { isSparkChannel: true },
      { isSparkChannel: false },
      { isSparkChannel: true, name: 'Ops' },
    ])
      expect(canChangeChannelSettings(member, channel, change)).toEqual(
        deny({ kind: 'refused', message: ONLY_ADMINS_CHOOSE_SPARK_MESSAGE }),
      );
  });

  it.each([
    ['name', { name: 'Ops' }],
    ['description', { description: '' }],
    ['resolve setting', { resolvePolicy: 'any_member' as const }],
    ['visibility', { visibility: 'public' as const }],
  ])('refuses a company Admin who changes the %s with it', (_name, other) => {
    expect(canChangeChannelSettings(admin, outsider, { isSparkChannel: true, ...other })).toEqual(
      deny({ kind: 'refused', message: 'Only Channel admins change this Channel’s settings.' }),
    );
  });

  it('refuses an empty change from someone who isn’t its Channel admin', () => {
    expect(canChangeChannelSettings(admin, outsider, {})).toEqual(
      deny({ kind: 'refused', message: 'Only Channel admins change this Channel’s settings.' }),
    );
  });

  it('refuses it in a Private channel, even from an Admin who is in it', () => {
    expect(
      canChangeChannelSettings(
        admin,
        { ...channelAdmin, visibility: 'private' },
        { isSparkChannel: false },
      ),
    ).toEqual(deny({ kind: 'refused', message: SPARK_IS_PUBLIC_MESSAGE }));
  });

  it('keeps a Private channel the Admin isn’t in hidden', () => {
    expect(
      canChangeChannelSettings(
        admin,
        { ...outsider, visibility: 'private' },
        { isSparkChannel: true },
      ),
    ).toEqual(deny({ kind: 'hidden' }));
  });

  it.each([
    ['an Admin who is its Channel admin', channelAdmin],
    ['an Admin who isn’t in it', outsider],
  ])('refuses %s in an Archived channel', (_name, channel) => {
    expect(
      canChangeChannelSettings(admin, { ...channel, isArchived: true }, { isSparkChannel: true }),
    ).toMatchObject({ allow: false, reason: { kind: 'refused' } });
  });
});

// Archive and unarchive (#43).
describe.each([
  ['canArchiveChannel', canArchiveChannel, false],
  ['canUnarchiveChannel', canUnarchiveChannel, true],
] as const)('%s', (_fn, decide, isArchived) => {
  const channel = (overrides: Partial<Parameters<typeof canArchiveChannel>[1]> = {}) => ({
    visibility: 'public' as const,
    isMember: true,
    isChannelAdmin: false,
    isArchived,
    ...overrides,
  });

  it.each([
    ['a Channel admin of a Public channel', member, channel({ isChannelAdmin: true })],
    [
      'a Channel admin of a Private channel',
      member,
      channel({ visibility: 'private', isChannelAdmin: true }),
    ],
    ['a company Admin who is a member of a Public channel', admin, channel()],
    ['a company Admin who isn’t a member of a Public channel', admin, channel({ isMember: false })],
    [
      'a company Admin who is a member of a Private channel',
      admin,
      channel({ visibility: 'private' }),
    ],
  ])('allows %s', (_name, actor, access) => {
    expect(decide(actor, access)).toEqual(allow());
  });

  it.each([
    ['a Member', member],
    ['a company Admin', admin],
  ])('hides a Private channel from %s who isn’t in it', (_name, actor) => {
    expect(decide(actor, channel({ visibility: 'private', isMember: false }))).toEqual(
      deny({ kind: 'hidden' }),
    );
  });

  it.each([
    ['a plain member', member, channel()],
    ['a non-member of a Public channel', member, channel({ isMember: false })],
    ['a plain member of a Private channel', member, channel({ visibility: 'private' })],
  ])('refuses %s', (_name, actor, access) => {
    expect(decide(actor, access)).toEqual(
      deny({ kind: 'refused', message: ARCHIVE_REFUSED_MESSAGE }),
    );
  });
});

describe('archiving an Archived channel', () => {
  it('is refused, even for its Channel admin: only unarchiving works there', () => {
    const archived = {
      visibility: 'public' as const,
      isMember: true,
      isChannelAdmin: true,
      isArchived: true,
    };
    expect(canArchiveChannel(member, archived)).toEqual(
      deny({ kind: 'refused', message: 'This Channel is already archived.' }),
    );
  });
});

describe('unarchiving a Channel that isn’t Archived', () => {
  it('is allowed and changes nothing, like reopening an open Thread', () => {
    const open = {
      visibility: 'public' as const,
      isMember: true,
      isChannelAdmin: true,
      isArchived: false,
    };
    expect(canUnarchiveChannel(member, open)).toEqual(allow());
  });
});

describe('channelActions', () => {
  const access = { visibility: 'public' as const, isMember: true, isChannelAdmin: true };
  it('offers both on an open Channel to its Channel admin (Unarchive changes nothing there)', () => {
    expect(channelActions(member, { ...access, isArchived: false })).toEqual({
      archive: true,
      unarchive: true,
      setSparkChannel: false,
      viewAsAdmin: false,
      delete: false,
    });
  });

  it('offers only Unarchive on an Archived channel', () => {
    expect(channelActions(member, { ...access, isArchived: true })).toEqual({
      archive: false,
      unarchive: true,
      setSparkChannel: false,
      viewAsAdmin: false,
      delete: false,
    });
  });

  it('offers neither to a plain member', () => {
    expect(channelActions(member, { ...access, isChannelAdmin: false, isArchived: false })).toEqual(
      {
        archive: false,
        unarchive: false,
        setSparkChannel: false,
        viewAsAdmin: false,
        delete: false,
      },
    );
  });

  it('offers the Spark setting to a company Admin on an open Public channel only', () => {
    const outsider = { ...access, isMember: false, isChannelAdmin: false, isArchived: false };
    expect(channelActions(admin, outsider).setSparkChannel).toBe(true);
    expect(channelActions(admin, { ...outsider, isArchived: true }).setSparkChannel).toBe(false);
    const privateChannelAdmin = { ...access, visibility: 'private' as const, isArchived: false };
    expect(channelActions(admin, privateChannelAdmin).setSparkChannel).toBe(false);
  });
});

// Deleting a Channel (#223).
describe('canDeleteChannel', () => {
  it.each([
    ['a Public channel they aren’t in', place('public', null)],
    ['an Archived Public channel', place('public', null, true)],
    ['a Private channel they’re a plain member of', place('private', 'member')],
    ['an Archived Private channel they’re in', place('private', 'member', true)],
  ])('lets a company Admin delete %s', (_name, channel) => {
    expect(canDeleteChannel(admin, channel)).toEqual(allow());
    expect(channelActions(admin, channel).delete).toBe(true);
  });

  it('hides a Private channel from a company Admin who isn’t in it, viewing it or not', () => {
    expect(canDeleteChannel(admin, place('private', null))).toEqual(deny({ kind: 'hidden' }));
    expect(channelActions(admin, place('private', null)).delete).toBe(false);
  });

  it.each([
    ['a non-member', place('public', null)],
    ['a plain member', place('private', 'member')],
    ['a Channel admin', place('public', 'channelAdmin')],
  ])('refuses %s who isn’t a company Admin', (_name, channel) => {
    expect(canDeleteChannel(member, channel)).toEqual(
      deny({ kind: 'refused', message: 'Only Admins can delete a Channel.' }),
    );
  });
});
