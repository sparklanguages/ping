import { describe, expect, it } from 'vitest';
import type { Actor } from './actor';
import { allow, deny } from './decision';
import { canSearch, canSearchInChannel } from './search';

const member: Actor = { staffId: '00000000-0000-4000-8000-0000000000a1', role: 'member' };
const admin: Actor = { staffId: '00000000-0000-4000-8000-0000000000a2', role: 'admin' };

const at = (visibility: 'public' | 'private', isMember: boolean, hasSharedThread = false) => ({
  visibility,
  isMember,
  hasSharedThread,
  isArchived: false,
});

describe('canSearch', () => {
  it.each([member, admin])('allows anyone: row-level security decides what they find', (actor) => {
    expect(canSearch(actor)).toEqual(allow());
  });
});

describe('canSearchInChannel', () => {
  it.each([member, admin])('allows In: a Public channel, joined or not', (actor) => {
    expect(canSearchInChannel(actor, at('public', false))).toEqual(allow());
  });

  it.each([member, admin])('allows In: a Private channel they are in', (actor) => {
    expect(canSearchInChannel(actor, at('private', true))).toEqual(allow());
  });

  it('allows In: a Private channel with a Thread shared with them', () => {
    expect(canSearchInChannel(member, at('private', false, true))).toEqual(allow());
  });

  it.each([member, admin])(
    'hides a Private channel they are not in, company Admins included',
    (actor) => {
      expect(canSearchInChannel(actor, at('private', false))).toEqual(deny({ kind: 'hidden' }));
    },
  );
});
