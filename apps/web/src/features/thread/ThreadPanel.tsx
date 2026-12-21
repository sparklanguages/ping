import type { ThreadView } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import {
  BellIcon,
  BellOffIcon,
  CheckIcon,
  ChevronLeftIcon,
  CircleCheckIcon,
  RotateCcwIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { RichTextView } from '#/components/rich-text/RichTextView';
import { SidePanel } from '#/components/SidePanel';
import { ThreadNumber } from '#/components/ThreadNumber';
import { Button, buttonVariants } from '#/components/ui/button';
import { ButtonSkeleton, ThreadPanelSkeleton } from '#/components/ViewSkeletons';
import { cn } from '#/lib/utils';
import { FormError } from '../../components/FormError';
import { NotFound } from '../../components/NotFound';
import { PostedAt } from '../../components/PostedAt';
import { ApiError } from '../../lib/api-client';
import { authClient } from '../../lib/auth-client';
import { useMarkRead, useMuteThread, useReopenThread, useThread, useThreadResponses } from './api';
import { Byline } from './Byline';
import {
  ContentMenu,
  ContentMenuCopyLink,
  ContentMenuDelete,
  ContentMenuEdit,
  ContentMenuSeparator,
  EditedMark,
} from './ContentMenu';
import { DeleteThreadDialog } from './DeleteDialogs';
import { EditThreadDialog } from './EditThreadDialog';
import { PostAttachments } from './PostAttachments';
import { Reactions } from './Reactions';
import { ResolveThreadDialog } from './ResolveThreadDialog';
import { SaveButton } from './SaveButton';
import { ThreadResponseComposer, ThreadResponseList } from './ThreadResponses';
import { isAtBottom, openAtResponseId, whatsNew } from './whats-new';

/**
 * The Thread view: a side panel on the right of the Channel view on a laptop, full
 * screen on a phone (screens.md › Thread view). The Thread, its Thread Responses, and the
 * composer at the bottom for members. Its "N new" divider marks what's new since the viewer's Ping began.
 */
export function ThreadPanel({
  channelId,
  threadId,
  scrollToResponseId,
}: {
  channelId: string;
  threadId: string;
  /** A Thread Response to scroll to, when a search result opened the Thread. */
  scrollToResponseId?: string | undefined;
}) {
  const thread = useThread(channelId, threadId);
  const markRead = useMarkRead();
  const reopen = useReopenThread(channelId, threadId);
  const [resolving, setResolving] = useState(false);
  const title = thread.data?.title ?? 'Thread';
  return (
    <SidePanel label={title}>
      {/* Wraps on a phone: the Thread's controls drop under the way back when they don't fit. */}
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-2 md:px-5">
        {/* Phone: the panel covers the Channel, so the way back says where it goes. */}
        <Link
          to="/channels/$channelId"
          params={{ channelId }}
          className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-ml-2 md:hidden')}
        >
          <ChevronLeftIcon aria-hidden="true" />
          Back to Channel
        </Link>
        <span className="text-small font-semibold text-muted-foreground max-md:hidden">Thread</span>
        <div className="ml-auto flex items-center gap-2">
          {thread.data ? (
            <ThreadAttention thread={thread.data} />
          ) : thread.isPending ? (
            // Save and Mute, so the header keeps its height when they arrive.
            <div aria-hidden="true" className="flex items-center gap-2">
              <ButtonSkeleton size="sm" width="w-20 max-md:w-8" />
              <ButtonSkeleton size="sm" width="w-20 max-md:w-8" />
            </div>
          ) : null}
          {/* Acknowledge: opening the Thread never clears its Ping, so this does. */}
          {thread.data?.ping ? (
            <Button
              variant="outline"
              size="sm"
              disabled={markRead.isPending}
              onClick={() => markRead.mutate({ channelId, threadId })}
            >
              <CheckIcon aria-hidden="true" />
              Mark read
            </Button>
          ) : null}
          {thread.data?.canResolve && !thread.data.resolvedAt ? (
            <Button variant="outline" size="sm" onClick={() => setResolving(true)}>
              <CircleCheckIcon aria-hidden="true" />
              Resolve
            </Button>
          ) : null}
          <Link
            to="/channels/$channelId"
            params={{ channelId }}
            aria-label="Close Thread"
            className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'max-md:hidden')}
          >
            <XIcon aria-hidden="true" />
          </Link>
        </div>
      </header>
      {thread.data?.resolvedAt ? (
        <ResolvedStrip
          resolvedAt={thread.data.resolvedAt}
          resolvedByName={thread.data.resolvedByName}
          canReopen={thread.data.canResolve}
          reopening={reopen.isPending}
          onReopen={() => reopen.mutate()}
        />
      ) : null}
      {reopen.isError ? (
        <FormError className="mx-4 mt-2 md:mx-5">{reopen.error.message}</FormError>
      ) : null}
      {resolving ? (
        <ResolveThreadDialog
          channelId={channelId}
          threadId={threadId}
          onClose={() => setResolving(false)}
        />
      ) : null}
      {thread.isPending ? (
        <ThreadPanelSkeleton />
      ) : thread.isError ? (
        thread.error instanceof ApiError && thread.error.status === 404 ? (
          <NotFound
            title="Thread not found"
            note="It may have been deleted, or the link is wrong."
          />
        ) : (
          <p className="py-10 text-center text-destructive" role="alert">
            {thread.error.message}
          </p>
        )
      ) : (
        <ThreadBody thread={thread.data} scrollToResponseId={scrollToResponseId} />
      )}
    </SidePanel>
  );
}

/**
 * Says a Thread is Resolved, by whom and when, under the panel's header. Reopen sits in
 * it for whoever the Channel's "Who can resolve threads?" setting allows.
 */
function ResolvedStrip({
  resolvedAt,
  resolvedByName,
  canReopen,
  reopening,
  onReopen,
}: {
  resolvedAt: string;
  resolvedByName: string | null;
  canReopen: boolean;
  reopening: boolean;
  onReopen(): void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b bg-muted px-4 py-2.5 md:px-5">
      <CircleCheckIcon aria-hidden="true" className="size-4 shrink-0 text-foreground" />
      <p className="text-sm">
        <span className="font-semibold">Resolved</span>
        <span className="text-muted-foreground">
          {resolvedByName ? ` by ${resolvedByName}` : null}
          {' · '}
          <PostedAt at={resolvedAt} format="long" />
        </span>
      </p>
      {canReopen ? (
        <Button
          variant="outline"
          size="sm"
          className="ml-auto"
          disabled={reopening}
          onClick={onReopen}
        >
          <RotateCcwIcon aria-hidden="true" />
          Reopen
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Save and Mute for the open Thread. On a phone they show only their icons, so the
 * header fits.
 */
function ThreadAttention({ thread }: { thread: ThreadView }) {
  const mute = useMuteThread(thread.channelId, thread.id);
  return (
    <>
      <SaveButton thread={thread} className="max-md:[&>span]:sr-only" />
      <Button
        variant="ghost"
        size="sm"
        className="max-md:[&>span]:sr-only"
        aria-pressed={thread.isMuted}
        title={
          thread.isMuted
            ? 'Muted: new Thread Responses here don’t Ping you'
            : 'Stop new Thread Responses here Pinging you'
        }
        disabled={mute.isPending}
        onClick={() => mute.mutate(!thread.isMuted)}
      >
        {thread.isMuted ? <BellOffIcon aria-hidden="true" /> : <BellIcon aria-hidden="true" />}
        <span>{thread.isMuted ? 'Muted' : 'Mute'}</span>
      </Button>
    </>
  );
}

type OpenDialog = 'none' | 'edit' | 'delete';

function ThreadBody({
  thread,
  scrollToResponseId,
}: {
  thread: ThreadView;
  scrollToResponseId: string | undefined;
}) {
  const responses = useThreadResponses(thread.channelId, thread.id);
  // The same query ThreadPanel reads, watched here for when its refetch settles.
  const threadFetching = useThread(thread.channelId, thread.id).isFetching;
  const staffMemberId = authClient.useSession().data?.user.id;
  const [dialog, setDialog] = useState<OpenDialog>('none');
  const list = responses.data?.responses ?? [];
  const news = whatsNew(thread, list, thread.ping);
  const openAtId = openAtResponseId(list, news, scrollToResponseId);
  const lastResponseId = list.at(-1)?.id;
  // Both queries settled, so a reopen decides on fresh data, not on what was cached.
  const settled = responses.isSuccess && !responses.isFetching && !threadFetching;
  const scroller = useRef<HTMLDivElement>(null);
  // Set once this open has placed the view (ThreadPanel is keyed by Thread, so each open
  // starts afresh): the last Thread Response shown since.
  const placed = useRef<{ lastResponseId: string | undefined } | null>(null);
  // Kept by onScroll, so it says where the viewer was before a new Thread Response grew the list.
  const atBottom = useRef(false);
  // eslint-disable-next-line no-restricted-syntax -- moves the DOM's scroll position, outside React: once per open to the "N new" divider, then to a live arrival only when the viewer was at the bottom.
  useEffect(() => {
    const element = scroller.current;
    if (!settled || !element) return;
    if (!placed.current) {
      placed.current = { lastResponseId };
      if (openAtId) {
        document.getElementById(`thread-response-${openAtId}`)?.scrollIntoView({ block: 'start' });
      }
      atBottom.current = isAtBottom(element);
      return;
    }
    if (placed.current.lastResponseId === lastResponseId) return;
    placed.current.lastResponseId = lastResponseId;
    if (atBottom.current) element.scrollTo({ top: element.scrollHeight });
  }, [settled, openAtId, lastResponseId]);
  // What a Thread delete takes with it: other people's text, not placeholders. Unknown
  // until the Thread Responses load.
  const othersResponseCount = responses.isSuccess
    ? list.filter((r) => !r.isDeleted && r.author.staffId !== staffMemberId).length
    : undefined;
  return (
    <>
      <div
        ref={scroller}
        onScroll={(event) => {
          atBottom.current = isAtBottom(event.currentTarget);
        }}
        className="min-h-0 flex-1 overflow-auto px-4 py-4 md:px-5"
      >
        {/* A Thread new to the viewer is tinted, like the new Thread Responses under it. */}
        <article
          data-new={news.threadIsNew ? '' : undefined}
          className={cn(news.threadIsNew && '-mx-2 rounded-lg bg-ping/5 px-2 py-1.5')}
        >
          <div className="flex items-center gap-2">
            <Byline author={thread.author} at={thread.createdAt} />
            <EditedMark edited={thread.edited} />
            <div className="ml-auto">
              <ContentMenu label="Thread actions">
                <ContentMenuCopyLink channelId={thread.channelId} threadId={thread.id} />
                {thread.canEdit || thread.canDelete ? <ContentMenuSeparator /> : null}
                {thread.canEdit ? <ContentMenuEdit onClick={() => setDialog('edit')} /> : null}
                {thread.canDelete ? (
                  <ContentMenuDelete onClick={() => setDialog('delete')} />
                ) : null}
              </ContentMenu>
            </div>
          </div>
          <h2 className="mt-2 text-lg font-bold [overflow-wrap:anywhere]">
            <ThreadNumber number={thread.number} className="text-base font-semibold" />
            {thread.title}
          </h2>
          <RichTextView doc={thread.body} mentionNames={thread.mentionNames} className="mt-2" />
          <PostAttachments
            channelId={thread.channelId}
            threadId={thread.id}
            attachments={thread.attachments}
            removed={thread.removedAttachments}
          />
          <Reactions
            channelId={thread.channelId}
            threadId={thread.id}
            reactions={thread.reactions}
            canReact={thread.canReact}
          />
        </article>
        {responses.isError ? (
          <p className="mt-5 text-destructive" role="alert">
            {responses.error.message}
          </p>
        ) : (
          <ThreadResponseList
            channelId={thread.channelId}
            responses={list}
            news={news}
            scrollToId={scrollToResponseId}
          />
        )}
      </div>
      {thread.canRespond && staffMemberId ? (
        <div className="max-h-[50%] shrink-0 overflow-auto border-t px-4 py-3 md:px-5">
          {thread.resolvedAt ? (
            <p className="mb-2 text-small text-muted-foreground">
              This Thread is Resolved. Your Thread Response won’t reopen it.
            </p>
          ) : null}
          <ThreadResponseComposer
            channelId={thread.channelId}
            threadId={thread.id}
            staffMemberId={staffMemberId}
          />
        </div>
      ) : null}
      {dialog === 'edit' ? (
        <EditThreadDialog thread={thread} onClose={() => setDialog('none')} />
      ) : dialog === 'delete' ? (
        <DeleteThreadDialog
          thread={thread}
          othersResponseCount={othersResponseCount}
          onClose={() => setDialog('none')}
        />
      ) : null}
    </>
  );
}
