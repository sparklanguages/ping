import { describe, expect, it } from 'vitest';
import { MentionOutsideError } from '../lib/errors';
import type { Actor } from './actor';
import { allow, deny } from './decision';
import {
  canListMentionCandidates,
  canMention,
  canMentionInEdit,
  MENTION_REFUSED,
  outsidePeopleToAdd,
} from './mention';

const actor: Actor = { staffId: '00000000-0000-4000-8000-0000000000a1', role: 'member' };

describe('canMention', () => {
  it('allows Mentioning any active Staff member, wherever they are: it gives no access', () => {
    expect(canMention(actor, { state: 'active' })).toEqual(allow());
  });

  it.each(['invited', 'deactivated'] as const)('refuses an %s Staff member', (state) => {
    expect(canMention(actor, { state })).toEqual(
      deny({ kind: 'refused', message: MENTION_REFUSED }),
    );
  });

  it('refuses someone who is not a Staff member at all', () => {
    expect(canMention(actor, undefined)).toEqual(
      deny({ kind: 'refused', message: MENTION_REFUSED }),
    );
  });
});

describe('canListMentionCandidates', () => {
  const at = (visibility: 'public' | 'private', isMember: boolean, hasSharedThread = false) => ({
    visibility,
    isMember,
    hasSharedThread,
    isArchived: false,
  });

  it('follows seeing the Channel: a Public one for anyone, a Private one for those in it or in a Thread of it', () => {
    expect(canListMentionCandidates(actor, at('public', false))).toEqual(allow());
    expect(canListMentionCandidates(actor, at('private', true))).toEqual(allow());
    expect(canListMentionCandidates(actor, at('private', false, true))).toEqual(allow());
  });

  it('hides a Private channel from everyone else', () => {
    expect(canListMentionCandidates(actor, at('private', false))).toEqual(deny({ kind: 'hidden' }));
  });
});

describe('canMentionInEdit', () => {
  const outsider = { visibility: 'public', isMember: false, isArchived: false } as const;
  const member: Actor = { staffId: '00000000-0000-4000-8000-0000000000a1', role: 'member' };

  it('allows members, anyone the Thread is shared with, and company Admins', () => {
    const outside = { isShared: false };
    expect(canMentionInEdit(member, { ...outsider, isMember: true }, outside)).toEqual(allow());
    expect(canMentionInEdit(member, outsider, { isShared: true })).toEqual(allow());
    expect(canMentionInEdit({ ...member, role: 'admin' }, outsider, outside)).toEqual(allow());
  });

  it('goes by the share in a Private channel, for company Admins too', () => {
    const sharee = { ...outsider, visibility: 'private' } as const;
    const admin: Actor = { ...member, role: 'admin' };
    expect(canMentionInEdit(admin, sharee, { isShared: true })).toEqual(allow());
    expect(canMentionInEdit(admin, sharee, { isShared: false })).toEqual(deny({ kind: 'hidden' }));
  });

  it('refuses an author who can no longer respond', () => {
    expect(canMentionInEdit(member, outsider, { isShared: false }).allow).toBe(false);
  });
});

describe('outsidePeopleToAdd', () => {
  const outside = { isMember: false, isShared: false };
  const people = new Map([
    ['jordi', { name: 'Jordi Puig', ...outside, isMember: true }],
    ['marta', { name: 'Marta Ruiz', ...outside, isShared: true }],
    ['nuria', { name: 'Núria Costa', ...outside }],
    ['pablo', { name: 'Pablo Serra', ...outside }],
    [actor.staffId, { name: 'Laura Gómez', ...outside }],
  ]);

  it('adds those chosen, and leaves out members, people it’s shared with and the actor', () => {
    const add = ['jordi', 'marta', 'nuria', actor.staffId, 'somebody-not-mentioned'];
    expect(outsidePeopleToAdd({ people }, actor.staffId, { add, dontAdd: ['pablo'] })).toEqual([
      'nuria',
    ]);
  });

  it('refuses with everyone outside who has no choice yet', () => {
    const choose = () =>
      outsidePeopleToAdd({ people }, actor.staffId, { add: ['nuria'], dontAdd: [] });
    expect(choose).toThrow(MentionOutsideError);
    expect(choose).toThrow(
      expect.objectContaining({ people: [{ staffId: 'pablo', name: 'Pablo Serra' }] }),
    );
  });
});
