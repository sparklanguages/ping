import { describe, expect, it } from 'vitest';
import type { Actor } from './actor';
import { canListOwnSaved, canRemoveSavedThread, canSaveThread } from './attention';
import { allow, deny } from './decision';
import type { ThreadChannelAccess, ThreadShareState } from './thread';

const member: Actor = { staffId: '00000000-0000-4000-8000-0000000000a1', role: 'member' };
const admin: Actor = { staffId: '00000000-0000-4000-8000-0000000000a2', role: 'admin' };

const channel = (
  visibility: 'public' | 'private',
  isMember: boolean,
  isArchived = false,
  isShared = false,
): ThreadChannelAccess & ThreadShareState => ({ visibility, isMember, isArchived, isShared });

describe('canListOwnSaved', () => {
  it.each([member, admin])('allows anyone', (actor) => {
    expect(canListOwnSaved(actor)).toEqual(allow());
  });
});

describe.each([
  ['canSaveThread', canSaveThread],
  ['canRemoveSavedThread', canRemoveSavedThread],
])('%s: anyone who can read the Thread', (_name, decide) => {
  it.each([
    ['a member of a Public channel', channel('public', true)],
    ['a non-member of a Public channel', channel('public', false)],
    ['a member of a Private channel', channel('private', true)],
    ['a member of an Archived channel', channel('public', true, true)],
    ['someone a Private channel’s Thread is shared with', channel('private', false, false, true)],
  ])('allows %s', (_who, access) => {
    expect(decide(member, access)).toEqual(allow());
  });

  it('hides a Private channel they aren’t in, from Admins too', () => {
    expect(decide(admin, channel('private', false))).toEqual(deny({ kind: 'hidden' }));
  });

  it('hides an Archived Private channel’s Thread from someone it’s shared with', () => {
    expect(decide(member, channel('private', false, true, true))).toEqual(deny({ kind: 'hidden' }));
  });
});
