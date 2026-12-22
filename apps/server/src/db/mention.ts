// Mentions, as both the Thread and the Thread Response features keep them (data-model.md ›
// On Threads and Thread Responses). Features don't share code, but both may use db/, like
// reaction-summary.ts. Every query runs in the request's transaction as ping_app, so
// row-level security applies: it refuses a Mention of someone who can't read the Thread.
import {
  type MentionChanges,
  type MentionChoices,
  type MentionNames,
  mentionChanges,
  mentionedStaffIds,
  type RichTextDoc,
  type StaffState,
} from '@ping/shared';
import { and, eq, inArray, type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { MentionOutsideError } from '../lib/errors';
import type { Tx } from './index';
import { channelMember, mention, staffMember, threadResponse, threadShare, user } from './schema';

/** A Thread or a Thread Response: the post a Mention is in. */
export type MentionPost = { threadId: string } | { threadResponseId: string };

const onPost = (post: MentionPost) =>
  'threadId' in post
    ? eq(mention.threadId, post.threadId)
    : eq(mention.threadResponseId, post.threadResponseId);

/** Each newly Mentioned person, as a save needs them, by Staff ID. */
type MentionedPeople = Map<
  string,
  { name: string; state: StaffState; isMember: boolean; isShared: boolean }
>;

/** What a save will change, and who it newly Mentions, for the permissions module. */
export type MentionPlan = { changes: MentionChanges; people: MentionedPeople };

/**
 * Compares the body's Mention nodes with the post's Mention rows (none for a new post) and
 * looks up everyone it newly Mentions: their name and state, whether they're in the Channel,
 * and whether the Thread (undefined while it's being started) is shared with them. A Staff ID
 * with no Staff member behind it is left out of `people`.
 */
export async function planMentions(
  tx: Tx,
  where: { channelId: string; threadId: string | undefined },
  post: MentionPost | undefined,
  body: RichTextDoc,
): Promise<MentionPlan> {
  const before = post
    ? (await tx.select({ staffId: mention.staffId }).from(mention).where(onPost(post))).map(
        (row) => row.staffId,
      )
    : [];
  const changes = mentionChanges(before, mentionedStaffIds(body));
  if (changes.added.length === 0) return { changes, people: new Map() };
  const rows = await tx
    .select({
      staffId: staffMember.id,
      name: user.name,
      state: sql<StaffState>`case
        when ${staffMember.deactivatedAt} is not null then 'deactivated'
        when ${staffMember.joinedAt} is null then 'invited'
        else 'active' end`,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
      isShared: where.threadId
        ? sql<boolean>`exists (
            select 1 from ${threadShare}
             where ${threadShare.threadId} = ${where.threadId}
               and ${threadShare.staffId} = ${staffMember.id})`
        : sql<boolean>`false`,
    })
    .from(staffMember)
    .innerJoin(user, eq(user.id, staffMember.id))
    .leftJoin(
      channelMember,
      and(eq(channelMember.staffId, staffMember.id), eq(channelMember.channelId, where.channelId)),
    )
    .where(inArray(staffMember.id, changes.added));
  return { changes, people: new Map(rows.map(({ staffId, ...rest }) => [staffId, rest])) };
}

/**
 * Who a save's choices add to the Thread: the newly Mentioned who are in neither the Channel
 * nor the Thread, other than the actor, and marked to be added. Throws when anyone outside
 * has no choice made, so check everything else that could refuse the save first.
 */
export function outsidePeopleToAdd(
  { people }: MentionPlan,
  actorId: string,
  choices: MentionChoices,
): string[] {
  const outside = [...people].flatMap(([staffId, { name, isMember, isShared }]) =>
    isMember || isShared || staffId === actorId ? [] : [{ staffId, name }],
  );
  const chosen = new Set([...choices.add, ...choices.dontAdd]);
  const unasked = outside.filter(({ staffId }) => !chosen.has(staffId));
  if (unasked.length > 0) throw new MentionOutsideError(unasked);
  const add = new Set(choices.add);
  return outside.map(({ staffId }) => staffId).filter((staffId) => add.has(staffId));
}

/**
 * Rebuilds a post's Mention rows from a save: adds the newly Mentioned and drops the rest,
 * leaving the others alone so only the added rows are new in this transaction. The fan-out
 * Pings exactly those.
 */
export async function saveMentions(
  tx: Tx,
  post: MentionPost,
  channelId: string,
  changes: MentionChanges,
): Promise<void> {
  if (changes.removed.length > 0) {
    await tx.delete(mention).where(and(onPost(post), inArray(mention.staffId, changes.removed)));
  }
  if (changes.added.length > 0) {
    await tx
      .insert(mention)
      .values(changes.added.map((staffId) => ({ ...post, channelId, staffId })));
  }
}

/** Removes every Mention in a post: deleting a Thread Response takes them with it. */
export async function removeMentions(tx: Tx, post: MentionPost): Promise<void> {
  await tx.delete(mention).where(onPost(post));
}

type MentionPostColumn = typeof mention.threadId | typeof mention.threadResponseId;

/** The current name of everyone Mentioned in the post whose ID is `id`, as JSON. */
export function mentionNamesSql(
  target: MentionPostColumn,
  id: SQL | AnyPgColumn,
): SQL<MentionNames> {
  return sql<MentionNames>`coalesce((
    select jsonb_object_agg(${mention.staffId}, ${user.name})
      from ${mention} join ${user} on ${user.id} = ${mention.staffId}
     where ${target} = ${id}), '{}'::jsonb)`;
}

/** "@You": whether the actor is Mentioned in the Thread or any of its Thread Responses. */
export function mentionsYouSql(threadId: SQL | AnyPgColumn, actorId: string): SQL<boolean> {
  return sql<boolean>`exists (
    select 1 from ${mention}
      left join ${threadResponse} on ${threadResponse.id} = ${mention.threadResponseId}
     where ${mention.staffId} = ${actorId}::uuid
       and (${mention.threadId} = ${threadId} or ${threadResponse.threadId} = ${threadId}))`;
}

/**
 * The active Staff members Mentioned in the Thread or its Thread Responses who are in neither
 * the Channel nor the Thread now, as JSON. Deleting a Thread Response takes its Mentions.
 */
export function outsideMentionsSql(threadId: AnyPgColumn): SQL<string[]> {
  return sql<string[]>`coalesce((
    select jsonb_agg(distinct ${mention.staffId})
      from ${mention}
      join ${staffMember} mentioned on mentioned.id = ${mention.staffId}
      left join ${threadResponse} on ${threadResponse.id} = ${mention.threadResponseId}
     where (${mention.threadId} = ${threadId} or ${threadResponse.threadId} = ${threadId})
       and mentioned.deactivated_at is null
       and not exists (
         select 1 from ${channelMember} present
          where present.channel_id = ${mention.channelId}
            and present.staff_id = ${mention.staffId})
       and not exists (
         select 1 from ${threadShare} added
          where added.thread_id = ${threadId} and added.staff_id = ${mention.staffId})
    ), '[]'::jsonb)`;
}
