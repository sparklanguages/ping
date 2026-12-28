// The Thread feature's queries. Each takes the request's ActorTx from withActorTx, so
// row-level security applies to every one: a Private channel the actor isn't in, and its
// Threads, read as missing, apart from a Thread shared with them.
import {
  extractBodyText,
  type RichTextDoc,
  THREAD_PAGE_SIZE,
  type ThreadListView,
  type ThreadPage,
  type ThreadShare,
  type ThreadView,
  toEditedMark,
} from '@ping/shared';
import { and, asc, desc, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { ActorTx } from '../../auth/actor';
import { schema } from '../../db';
import {
  attachPending,
  planAttach,
  postedAttachmentsSql,
  queueThreadFiles,
  removedAttachmentsSql,
} from '../../db/attachment';
import {
  type MentionPlan,
  mentionNamesSql,
  outsideMentionsSql,
  planMentions,
  saveMentions,
} from '../../db/mention';
import { acknowledgeOwnPing, postThreadResponse } from '../../db/post-thread-response';
import type { AuditEventKind } from '../../db/schema';
import { threadPreviewSql, threadRowColumns, toThreadRow } from '../../db/thread-row';
import { hasSharedThreadSql, isSharedSql } from '../../db/thread-share';
import {
  type AttachRequest,
  canAttachInEdit,
  withRemoveActions,
} from '../../permissions/attachment';
import type { SeeChannelAccess } from '../../permissions/channel';
import { canMentionInEdit } from '../../permissions/mention';
import { canReact } from '../../permissions/reaction';
import {
  canDeleteThread,
  canEditThread,
  canReadThread,
  canResolveThread,
  type ResolveAccess,
  type ThreadAuthorship,
  type ThreadShareState,
} from '../../permissions/thread';
import { canSendThreadResponse } from '../../permissions/thread-response';
import {
  canAddSelfToThread,
  canShareThread,
  canUnshareThread,
} from '../../permissions/thread-share';

const {
  attachment,
  auditEvent,
  channel,
  channelMember,
  mention,
  ping,
  staffMember,
  thread,
  threadShare,
  user,
} = schema;

/** The Channel as listing its Threads, and reading, resolving or starting one, need it. */
type ChannelOfThreads = ResolveAccess & SeeChannelAccess;

/**
 * The Thread's Channel, as the permissions module needs it, or undefined when it's
 * missing or hidden. (The Channel feature has its own view; features don't share code.)
 */
export async function findThreadChannel(
  { tx, actor }: ActorTx,
  channelId: string,
): Promise<ChannelOfThreads | undefined> {
  const [row] = await tx
    .select({
      visibility: channel.visibility,
      isMember: sql<boolean>`${channelMember.staffId} is not null`,
      isChannelAdmin: sql<boolean>`coalesce(${channelMember.isChannelAdmin}, false)`,
      isArchived: sql<boolean>`${channel.archivedAt} is not null`,
      resolvePolicy: channel.resolvePolicy,
      hasSharedThread: hasSharedThreadSql(actor.staffId),
    })
    .from(channel)
    .leftJoin(
      channelMember,
      and(eq(channelMember.channelId, channel.id), eq(channelMember.staffId, actor.staffId)),
    )
    .where(eq(channel.id, channelId));
  return row;
}

/**
 * Starts an ordinary Thread by the actor. The body has passed the allowlist; its plain
 * text is extracted here, on every save, for search and previews (ADR 0003). Returns the
 * new Thread's ID.
 */
export async function startThread(
  { tx, actor }: ActorTx,
  channelId: string,
  input: { title: string; body: RichTextDoc },
): Promise<string> {
  const [row] = await tx
    .insert(thread)
    .values({
      channelId,
      authorId: actor.staffId,
      title: input.title,
      body: input.body,
      bodyText: extractBodyText(input.body),
    })
    .returning({ id: thread.id });
  if (!row) throw new Error('A started Thread did not insert');
  return row.id;
}

/**
 * Who saving this description newly Mentions, checked against the Thread's Mention rows
 * (none while it's being started).
 */
export function planThreadMentions(
  { tx }: ActorTx,
  channelId: string,
  threadId: string | undefined,
  body: RichTextDoc,
): Promise<MentionPlan> {
  const post = threadId === undefined ? undefined : { threadId };
  return planMentions(tx, { channelId, threadId }, post, body);
}

/** Rebuilds the Thread's Mention rows from a save, after the Thread itself is written. */
export function saveThreadMentions(
  { tx }: ActorTx,
  channelId: string,
  threadId: string,
  plan: MentionPlan,
): Promise<void> {
  return saveMentions(tx, { threadId }, channelId, plan.changes);
}

/**
 * What attaching these pending Attachments to the Thread would mean: how many are the
 * actor's own pending ones, and how many the Thread already has (none while it's started).
 */
export function planThreadAttachments(
  { tx, actor }: ActorTx,
  threadId: string | undefined,
  ids: readonly string[],
): Promise<AttachRequest> {
  return planAttach(tx, actor.staffId, threadId === undefined ? undefined : { threadId }, ids);
}

/** Attaches the actor's pending Attachments to the Thread, after it's written. */
export function attachToThread(
  { tx, actor }: ActorTx,
  channelId: string,
  threadId: string,
  ids: readonly string[],
): Promise<void> {
  return attachPending(tx, actor.staffId, { threadId }, channelId, ids);
}

/** The column each sort orders by, with its name for the cursor's subquery. */
const SORT = {
  latest_activity: { column: thread.latestActivityAt, name: sql.raw('latest_activity_at') },
  date_started: { column: thread.createdAt, name: sql.raw('created_at') },
} as const;

/** Which Threads each Status shows. */
const STATUS = {
  open: isNull(thread.resolvedAt),
  resolved: isNotNull(thread.resolvedAt),
  all: undefined,
} as const;

/**
 * A page of one view of the Channel's Threads (product.md › A Channel's Thread list): by
 * Status, with or without the viewer's Pings, by Latest activity or Date started, newest
 * or oldest first, ties by ID. `after` is the last Thread of the page before; the next
 * page starts beyond it, wherever it is now (it may have been resolved since). The Open
 * view also counts the Resolved threads it hides. In a Private channel the viewer isn't in, it
 * lists, and counts, only the Threads shared with them, unless it's a company Admin's view of
 * the whole Channel, where nothing can be done to any of them.
 */
export async function listThreads(
  { tx, actor }: ActorTx,
  access: ResolveAccess & { isAdminView: boolean },
  channelId: string,
  view: ThreadListView & { after?: string | undefined },
): Promise<ThreadPage> {
  const { column, name } = SORT[view.sort];
  const order = view.direction === 'asc' ? asc : desc;
  const beyond = view.after
    ? sql`(${column}, ${thread.id}) ${view.direction === 'asc' ? sql`>` : sql`<`} (
        select t.${name}, t.id from ${thread} t
         where t.id = ${view.after} and t.channel_id = ${channelId})`
    : undefined;
  // Row-level security leaves only the viewer's own Pings to find.
  const withPings =
    view.pings === 'with'
      ? sql`exists (select 1 from ${ping} where ${ping.threadId} = ${thread.id})`
      : undefined;
  const { isAdminView } = access;
  const readsAll = access.visibility === 'public' || access.isMember || isAdminView;
  const inChannel = and(
    eq(thread.channelId, channelId),
    readsAll ? undefined : isSharedSql(actor.staffId),
  );
  const [rows, resolvedHidden] = await Promise.all([
    tx
      .select({ ...threadRowColumns(actor.staffId), preview: threadPreviewSql })
      .from(thread)
      .leftJoin(staffMember, eq(staffMember.id, thread.authorId))
      .leftJoin(user, eq(user.id, thread.authorId))
      .where(and(inChannel, STATUS[view.status], withPings, beyond))
      .orderBy(order(column), order(thread.id))
      .limit(THREAD_PAGE_SIZE + 1),
    view.status === 'open' ? countResolved(tx, and(inChannel, withPings)) : 0,
  ]);
  const page = rows.slice(0, THREAD_PAGE_SIZE);
  return {
    threads: page.map(({ preview, ...row }) => ({
      ...toThreadRow(row, !isAdminView && canReact(actor, access, row).allow),
      preview,
    })),
    nextCursor: rows.length > THREAD_PAGE_SIZE ? (page.at(-1)?.id ?? null) : null,
    resolvedHidden,
  };
}

async function countResolved(tx: ActorTx['tx'], where: ReturnType<typeof and>) {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(thread)
    .where(and(where, STATUS.resolved));
  return row?.count ?? 0;
}

const editor = alias(user, 'editor');
const resolver = alias(user, 'resolver');
const sharer = alias(user, 'sharer');

/**
 * Everyone the Thread is shared with, as the Thread view shows them: the actor first, then in
 * the order they were added, without Channel members and Deactivated people.
 */
async function listSharedWith(
  { tx, actor }: ActorTx,
  access: ResolveAccess,
  target: ThreadShareState & { threadId: string; authorId: string | null },
): Promise<ThreadShare[]> {
  // A share does nothing in an Archived channel.
  if (access.isArchived) return [];
  const rows = await tx
    .select({
      staffId: threadShare.staffId,
      name: user.name,
      sharedById: threadShare.sharedBy,
      sharedByName: sharer.name,
      sharedAt: threadShare.sharedAt,
    })
    .from(threadShare)
    .innerJoin(staffMember, eq(staffMember.id, threadShare.staffId))
    .innerJoin(user, eq(user.id, threadShare.staffId))
    .innerJoin(sharer, eq(sharer.id, threadShare.sharedBy))
    .leftJoin(
      channelMember,
      and(
        eq(channelMember.channelId, threadShare.channelId),
        eq(channelMember.staffId, threadShare.staffId),
      ),
    )
    .where(
      and(
        eq(threadShare.threadId, target.threadId),
        isNull(staffMember.deactivatedAt),
        isNull(channelMember.staffId),
      ),
    )
    .orderBy(
      desc(sql`${threadShare.staffId} = ${actor.staffId}::uuid`),
      asc(threadShare.sharedAt),
      asc(user.name),
      asc(threadShare.staffId),
    );
  return rows.map(({ sharedById, sharedByName, sharedAt, ...person }) => ({
    ...person,
    sharedBy: { staffId: sharedById, name: sharedByName },
    sharedAt: sharedAt.toISOString(),
    canUnshare: canUnshareThread(actor, access, {
      staffId: person.staffId,
      sharedBy: sharedById,
      threadAuthorId: target.authorId,
      isShared: target.isShared,
    }).allow,
  }));
}

/**
 * One Thread in the Channel, with what the actor may do with it, or undefined when it's
 * missing, hidden or in another Channel.
 */
export async function findThread(
  ctx: ActorTx,
  access: ResolveAccess,
  channelId: string,
  threadId: string,
): Promise<ThreadView | undefined> {
  const { tx, actor } = ctx;
  const [row] = await tx
    .select({
      ...threadRowColumns(actor.staffId),
      // Every Attachment, where a Thread row shows the first few.
      attachments: postedAttachmentsSql(attachment.threadId, thread.id),
      removedAttachments: removedAttachmentsSql(attachment.threadId, thread.id),
      body: thread.body,
      mentionNames: mentionNamesSql(mention.threadId, thread.id),
      editedAt: thread.editedAt,
      editedBy: thread.editedBy,
      editorName: editor.name,
      resolvedByName: resolver.name,
      outsideMentions: outsideMentionsSql(thread.id),
      pingFirstAt: sql<Date | null>`(
        select ${ping.firstAt} from ${ping}
         where ${ping.threadId} = ${thread.id} and ${ping.staffId} = ${actor.staffId}::uuid)`,
    })
    .from(thread)
    .leftJoin(staffMember, eq(staffMember.id, thread.authorId))
    .leftJoin(user, eq(user.id, thread.authorId))
    .leftJoin(editor, eq(editor.id, thread.editedBy))
    .leftJoin(resolver, eq(resolver.id, thread.resolvedBy))
    .where(and(eq(thread.id, threadId), eq(thread.channelId, channelId)));
  if (!row) return undefined;
  const {
    body,
    mentionNames,
    editedAt,
    editedBy,
    editorName,
    resolvedByName,
    outsideMentions,
    pingFirstAt,
    attachments,
    removedAttachments,
    ...rest
  } = row;
  const isResolved = rest.resolvedAt !== null;
  const { isShared } = rest;
  const authorship = { authorId: rest.authorId, isShared };
  return {
    ...toThreadRow({ ...rest, attachments }, canReact(actor, access, { isShared }).allow),
    attachments: withRemoveActions(actor, { ...access, isShared }, attachments),
    removedAttachments,
    // Written only through the allowlist, so it reads back as one.
    body: body as RichTextDoc,
    mentionNames,
    edited: toEditedMark({ authorId: rest.authorId, editedAt, editedBy, editorName }),
    resolvedByName: rest.resolvedAt ? resolvedByName : null,
    // Row-level security returned it, and only a company Admin's opening it explains that when
    // nothing else lets them read it.
    isAdminView: !canReadThread(actor, access, authorship).allow,
    canRespond: canSendThreadResponse(actor, access, { isResolved, isShared }).allow,
    canRespondOnceReopened:
      isResolved && canSendThreadResponse(actor, access, { isResolved: false, isShared }).allow,
    canAttachInEdit: canAttachInEdit(actor, access, { isShared }).allow,
    canMentionInEdit: canMentionInEdit(actor, access, { isShared }).allow,
    ping:
      rest.pingCount > 0 && pingFirstAt
        ? { count: rest.pingCount, firstAt: new Date(pingFirstAt).toISOString() }
        : null,
    canResolve: canResolveThread(actor, access, authorship).allow,
    sharedWith: await listSharedWith(ctx, access, { threadId, ...authorship }),
    canShare: canShareThread(actor, access, { isShared }).allow,
    canAddSelf:
      !access.isMember && !isShared && canAddSelfToThread(actor, access, { isShared }).allow,
    outsideMentions,
    canEdit: canEditThread(actor, access, authorship).allow,
    canDelete: canDeleteThread(actor, access, authorship).allow,
  };
}

/**
 * Who started a Thread in this Channel, and whether it's shared with the actor, or undefined
 * when it's missing or hidden.
 */
export async function findThreadAuthorship(
  { tx, actor }: ActorTx,
  channelId: string,
  threadId: string,
): Promise<(ThreadAuthorship & ThreadShareState) | undefined> {
  const [row] = await tx
    .select({ authorId: thread.authorId, isShared: isSharedSql(actor.staffId) })
    .from(thread)
    .where(and(eq(thread.id, threadId), eq(thread.channelId, channelId)));
  return row;
}

/** Replaces a Thread's title and description, marking who edited it and when. */
export async function editThread(
  { tx, actor }: ActorTx,
  threadId: string,
  input: { title: string; body: RichTextDoc },
): Promise<void> {
  await tx
    .update(thread)
    .set({
      title: input.title,
      body: input.body,
      bodyText: extractBodyText(input.body),
      editedAt: sql`now()`,
      editedBy: actor.staffId,
    })
    .where(eq(thread.id, threadId));
}

/**
 * Resolves an open Thread, marking who resolved it and when, or reopens a Resolved one.
 * Returns whether it changed anything: resolving a Resolved thread again keeps its first
 * resolver, and reopening an open one changes nothing.
 */
export async function setThreadResolved(
  { tx, actor }: ActorTx,
  channelId: string,
  threadId: string,
  resolved: boolean,
): Promise<boolean> {
  const target = and(eq(thread.id, threadId), eq(thread.channelId, channelId));
  const changed = resolved
    ? await tx
        .update(thread)
        .set({ resolvedAt: sql`now()`, resolvedBy: actor.staffId })
        .where(and(target, isNull(thread.resolvedAt)))
        .returning({ id: thread.id })
    : await tx
        .update(thread)
        .set({ resolvedAt: null, resolvedBy: null })
        .where(and(target, isNotNull(thread.resolvedAt)))
        .returning({ id: thread.id });
  return changed.length > 0;
}

/**
 * Posts the Thread Response that says the actor resolved or reopened the Thread, under
 * their current name. Returns the Thread Response's ID.
 */
export async function postResolveChangeResponse(
  { tx, actor }: ActorTx,
  where: { channelId: string; threadId: string },
  message: (name: string) => RichTextDoc,
): Promise<string> {
  const [me] = await tx.select({ name: user.name }).from(user).where(eq(user.id, actor.staffId));
  if (!me) throw new Error('The actor has no user row');
  return postThreadResponse(tx, actor.staffId, where, message(me.name));
}

/** Acknowledges the actor's Ping on the Thread by deleting it, if they have one. */
export function acknowledgePing({ tx, actor }: ActorTx, threadId: string): Promise<void> {
  return acknowledgeOwnPing(tx, actor.staffId, threadId);
}

/**
 * Deletes a Thread for real. Its Thread Responses (other people's included) go with it by
 * cascade, and so do all their reactions and Mentions (and the Thread's own); Pings go too
 * (the foreign key cascades), and so do Attachment rows, whose files are queued for
 * deletion first, in the same transaction.
 */
export async function deleteThread({ tx }: ActorTx, threadId: string): Promise<void> {
  await queueThreadFiles(tx, threadId);
  await tx.delete(thread).where(eq(thread.id, threadId));
}

/**
 * Records a company Admin changing someone else's Thread (product.md › Audit log). Only
 * the author or an Admin gets this far, so a change by anyone else is an Admin's. A System
 * thread is nobody's content, so editing or deleting one records nothing.
 */
export async function auditAdminChange(
  { tx, actor }: ActorTx,
  kind: Extract<AuditEventKind, 'admin_edited_thread' | 'admin_deleted_thread'>,
  where: { channelId: string; authorId: string | null },
): Promise<void> {
  if (where.authorId === null || where.authorId === actor.staffId) return;
  await tx.insert(auditEvent).values({
    actorId: actor.staffId,
    kind,
    channelId: where.channelId,
    targetStaffId: where.authorId,
  });
}
