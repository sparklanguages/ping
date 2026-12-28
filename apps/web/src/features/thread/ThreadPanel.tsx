import type { ThreadView } from '@ping/shared';
import { Link } from '@tanstack/react-router';
import {
  CheckIcon,
  ChevronLeftIcon,
  CircleCheckIcon,
  LockIcon,
  Maximize2Icon,
  Minimize2Icon,
  RotateCcwIcon,
  XIcon,
} from 'lucide-react';
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { RichTextView } from '#/components/rich-text/RichTextView';
import { SidePanel } from '#/components/SidePanel';
import { ThreadNumber } from '#/components/ThreadNumber';
import { Button, buttonVariants } from '#/components/ui/button';
import { ButtonSkeleton, SkeletonLine, ThreadPanelSkeleton } from '#/components/ViewSkeletons';
import { useLaptop } from '#/lib/use-laptop';
import { cn } from '#/lib/utils';
import { FormError } from '../../components/FormError';
import { NotFound } from '../../components/NotFound';
import { PostedAt } from '../../components/PostedAt';
import { ApiError } from '../../lib/api-client';
import { authClient } from '../../lib/auth-client';
import { useAddMe, useMarkRead, useReopenThread, useThread, useThreadResponses } from './api';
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
import { outsideMentions } from './OutsideMention';
import { PostAttachments } from './PostAttachments';
import { Reactions } from './Reactions';
import { ResolveThreadDialog } from './ResolveThreadDialog';
import { SaveButton } from './SaveButton';
import { SharedWith } from './SharedWith';
import { COMPOSER_ID, ThreadResponseComposer, ThreadResponseList } from './ThreadResponses';
import type { ThreadChannel } from './thread-channel';
import { readThreadViewMode, saveThreadViewMode, type ThreadViewMode } from './view-mode';
import { isAtBottom, openAtResponseId, whatsNew } from './whats-new';

/**
 * The Thread view: a side panel on the right of the Channel view on a laptop, or expanded
 * into a modal over the whole app, and full screen on a phone (screens.md › Thread view).
 * The Thread, its Thread Responses, and the composer at the bottom for members and
 * anyone it's shared with. Its "N
 * new" divider marks what's new since the viewer's Ping began. The mode is kept in this
 * browser; the router keys this by Thread, so each Thread opened reads it afresh.
 *
 * A company Admin's view of a Private channel they aren't in is read-only, under `adminBanner`.
 * Beside the Channel the page's own banner spans both, so the panel shows it only when it covers
 * the Channel: expanded, or on a phone.
 */
export function ThreadPanel({
  channelId,
  threadId,
  scrollToResponseId,
  channel,
  adminBanner,
}: {
  channelId: string;
  threadId: string;
  /** A Thread Response to scroll to, when a search result opened the Thread. */
  scrollToResponseId?: string | undefined;
  /** The Channel's name and visibility for the header, once the Channel view has them. */
  channel: ThreadChannel | undefined;
  adminBanner: ReactNode;
}) {
  const thread = useThread(channelId, threadId);
  const laptop = useLaptop();
  const [mode, setMode] = useState(readThreadViewMode);
  // A phone has no modal: the panel already fills the screen there.
  const shown: ThreadViewMode = laptop ? mode : 'panel';
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  function changeMode(next: ThreadViewMode) {
    saveThreadViewMode(next);
    setMode(next);
  }
  const toggle =
    shown === 'modal'
      ? { label: 'Collapse Thread', Icon: Minimize2Icon, next: 'panel' as const }
      : { label: 'Expand Thread', Icon: Maximize2Icon, next: 'modal' as const };
  return (
    <SidePanel
      label={(isGone(thread) ? undefined : thread.data?.title) ?? 'Thread'}
      mode={shown}
      initialFocus={toggleRef}
      onCollapse={() => {
        changeMode('panel');
        // The same button, now Expand.
        toggleRef.current?.focus();
      }}
    >
      {thread.data?.isAdminView && !isGone(thread) && (shown === 'modal' || !laptop)
        ? adminBanner
        : null}
      <ThreadContent
        channelId={channelId}
        threadId={threadId}
        scrollToResponseId={scrollToResponseId}
        channel={channel}
        thread={thread}
        modeToggle={
          <Button
            ref={toggleRef}
            variant="ghost"
            size="icon-sm"
            className="max-md:hidden"
            aria-label={toggle.label}
            title={toggle.label}
            onClick={() => changeMode(toggle.next)}
          >
            <toggle.Icon aria-hidden="true" />
          </Button>
        }
      />
    </SidePanel>
  );
}

/** The Channel the Thread is in, as plain text: `# Owners` and a lock for a Private channel. */
function ChannelHeading({ channel }: { channel: ThreadChannel | undefined }) {
  if (!channel) {
    return (
      <div aria-hidden="true" className="max-md:hidden">
        <SkeletonLine className="text-small" width="w-28" />
      </div>
    );
  }
  return (
    <p className="flex min-w-0 items-center gap-1 text-small font-semibold text-muted-foreground max-md:hidden">
      <span className="truncate">
        <span aria-hidden="true"># </span>
        {channel.name}
      </span>
      {channel.visibility === 'private' ? (
        <>
          <LockIcon aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="sr-only">, Private</span>
        </>
      ) : null}
    </p>
  );
}

/**
 * Whether the Thread was deleted, or can't be read any more. A failed refetch keeps the data
 * it had, so nothing of it may show once this is true.
 */
function isGone({ error }: ReturnType<typeof useThread>): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * The Thread view's header, Resolved strip and body, the same in the side panel and the
 * modal. `modeToggle` is the Expand or Collapse button.
 */
function ThreadContent({
  channelId,
  threadId,
  scrollToResponseId,
  channel,
  thread,
  modeToggle,
}: {
  channelId: string;
  threadId: string;
  scrollToResponseId: string | undefined;
  channel: ThreadChannel | undefined;
  thread: ReturnType<typeof useThread>;
  modeToggle: ReactNode;
}) {
  const gone = isGone(thread);
  const data = gone ? undefined : thread.data;
  const markRead = useMarkRead();
  const reopen = useReopenThread(channelId, threadId);
  const [resolving, setResolving] = useState(false);
  const viewer = authClient.useSession().data?.user;
  const header = useRef<HTMLElement>(null);
  const shareTrigger = useRef<HTMLButtonElement>(null);
  return (
    <>
      {/* Wraps on a phone: the Thread's controls drop under the way back when they don't fit.
          A container, so a narrow panel shows Save as an icon. */}
      <header
        ref={header}
        className="@container flex flex-wrap items-center gap-2 border-b px-4 py-2 md:px-5"
      >
        {/* Phone: the panel covers the Channel, so the way back says where it goes. */}
        <Link
          to="/channels/$channelId"
          params={{ channelId }}
          className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), '-ml-2 md:hidden')}
        >
          <ChevronLeftIcon aria-hidden="true" />
          Back to Channel
        </Link>
        <ChannelHeading channel={channel} />
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {data && viewer ? (
            <SharedWith
              thread={data}
              channel={channel}
              viewerId={viewer.id}
              triggerRef={shareTrigger}
              focusAfter={header}
            />
          ) : null}
          {data?.isAdminView ? null : data ? (
            // On a phone, or in a panel under 32rem, only its icon shows, so the header fits.
            <SaveButton
              thread={data}
              className="max-md:[&>span]:sr-only @max-lg:[&>span]:sr-only"
            />
          ) : thread.isPending ? (
            // Save, so the header keeps its height when it arrives.
            <div aria-hidden="true">
              <ButtonSkeleton size="sm" width="w-20 max-md:w-8" />
            </div>
          ) : null}
          {/* Acknowledge: opening the Thread never clears its Ping, so this does. */}
          {data?.ping ? (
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
          {data?.canResolve && !data.resolvedAt ? (
            <Button variant="outline" size="sm" onClick={() => setResolving(true)}>
              <CircleCheckIcon aria-hidden="true" />
              Resolve
            </Button>
          ) : null}
          {modeToggle}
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
      {data?.resolvedAt ? (
        <ResolvedStrip
          resolvedAt={data.resolvedAt}
          resolvedByName={data.resolvedByName}
          canReopen={data.canResolve}
          reopening={reopen.isPending}
          onReopen={() => reopen.mutate()}
        />
      ) : null}
      {reopen.isError ? (
        <FormError className="mx-4 mt-2 md:mx-5">{reopen.error.message}</FormError>
      ) : null}
      {resolving && data ? (
        <ResolveThreadDialog
          channelId={channelId}
          threadId={threadId}
          onClose={() => setResolving(false)}
        />
      ) : null}
      {thread.isPending ? (
        <ThreadPanelSkeleton />
      ) : thread.isError ? (
        gone ? (
          <NotFound
            title="Thread not found"
            note="It may have been deleted, it may not be shared with you any more, or the link is wrong."
          />
        ) : (
          <p className="py-10 text-center text-destructive" role="alert">
            {thread.error.message}
          </p>
        )
      ) : (
        <ThreadBody
          thread={thread.data}
          channel={channel}
          shareTrigger={shareTrigger}
          scrollToResponseId={scrollToResponseId}
          reopening={reopen.isPending}
          onReopen={() => reopen.mutate()}
        />
      )}
    </>
  );
}

/**
 * Says a Thread is Resolved, by whom and when, under the panel's header. Reopen sits in
 * it for whoever the Channel's "Who can resolve threads?" setting allows, and anyone the
 * Thread is shared with.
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

/** The grey box in the composer's place on a Resolved thread. */
function LockedBox({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg bg-muted p-4 text-center text-sm">
      {children}
    </div>
  );
}

function LockedText({
  resolvedByName,
  canReopen,
}: {
  resolvedByName: string | null;
  canReopen: boolean;
}) {
  return (
    <div>
      <p className="font-semibold text-balance">
        <LockIcon
          aria-hidden="true"
          className="mr-1.5 inline size-4 align-[-0.1875em] text-muted-foreground"
        />
        {canReopen || !resolvedByName ? 'This Thread is Resolved' : `Resolved by ${resolvedByName}`}
      </p>
      <p className="mt-0.5 text-pretty text-muted-foreground">
        {canReopen ? 'Reopen it to respond.' : 'Nobody can respond until it’s reopened.'}
      </p>
    </div>
  );
}

/**
 * Where the composer was, on a Resolved thread, and the composer's shape: nobody responds
 * until it's reopened. Offers Reopen to whoever may, and tells anyone else who resolved it,
 * so they know who to ask.
 */
function LockedNotice({
  ref,
  resolvedByName,
  canReopen,
  reopening,
  onReopen,
}: {
  /** The note itself, which takes focus from the composer it replaces. */
  ref: Ref<HTMLDivElement>;
  resolvedByName: string | null;
  canReopen: boolean;
  reopening: boolean;
  onReopen(): void;
}) {
  return (
    <LockedBox>
      {/* Takes no / as the search shortcut: it may still be part of what was being typed. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: not a control; it holds focus for the composer it replaces, and only keeps a key from the app's shortcuts */}
      <div
        ref={ref}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === '/') event.stopPropagation();
        }}
        className="outline-none"
      >
        <LockedText resolvedByName={resolvedByName} canReopen={canReopen} />
      </div>
      {canReopen ? (
        <Button
          variant="outline"
          className="border-input bg-background max-md:w-full"
          disabled={reopening}
          onClick={onReopen}
        >
          Reopen
        </Button>
      ) : null}
    </LockedBox>
  );
}

/**
 * Where the composer goes, for someone who can read the Thread but isn't in its Channel or
 * the Thread: adds them to it, which brings the composer.
 */
function AddMeNotice({
  channelName,
  adding,
  onAdd,
}: {
  channelName: string | undefined;
  adding: boolean;
  onAdd(): void;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-input p-4 text-center text-sm">
      <div>
        <p className="font-semibold">Want to respond?</p>
        <p className="mt-0.5 text-pretty text-muted-foreground">
          You’ll get this Thread’s Pings without joining {channelName ?? 'the Channel'}.
        </p>
      </div>
      <Button className="max-md:h-10 max-md:w-full" disabled={adding} onClick={onAdd}>
        {adding ? 'Adding…' : 'Add me to this Thread'}
      </Button>
    </div>
  );
}

/** AddMeNotice on a Resolved thread, in LockedNotice's box: adding them brings Reopen. */
function LockedAddMeNotice({
  resolvedByName,
  adding,
  onAdd,
}: {
  resolvedByName: string | null;
  adding: boolean;
  onAdd(): void;
}) {
  return (
    <LockedBox>
      <LockedText resolvedByName={resolvedByName} canReopen={false} />
      <Button
        variant="outline"
        className="border-input bg-background max-md:h-10 max-md:w-full"
        disabled={adding}
        onClick={onAdd}
      >
        {adding ? 'Adding…' : 'Add me to this Thread'}
      </Button>
    </LockedBox>
  );
}

type OpenDialog = 'none' | 'edit' | 'delete';

function ThreadBody({
  thread,
  channel,
  shareTrigger,
  scrollToResponseId,
  reopening,
  onReopen,
}: {
  thread: ThreadView;
  /** Undefined until the Channel has loaded. */
  channel: ThreadChannel | undefined;
  /** The header's Shared with control. */
  shareTrigger: RefObject<HTMLButtonElement | null>;
  scrollToResponseId: string | undefined;
  reopening: boolean;
  onReopen(): void;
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
  // On a phone the composer rests as one line until it's used, so it doesn't cover the Thread.
  const [composing, setComposing] = useState(false);
  const composer = useRef<HTMLDivElement>(null);
  // When the Thread was resolved, if that beat a Thread Response being sent. Compared with
  // the Thread's own time, so the message goes on reopening and a later resolve isn't blamed.
  const [refusedAt, setRefusedAt] = useState<string | null>(null);
  // eslint-disable-next-line no-restricted-syntax -- moves the DOM's scroll position, outside React: the unfolded composer takes room from the Thread, so a viewer at its end stays there.
  useEffect(() => {
    const element = scroller.current;
    if (composing && atBottom.current) element?.scrollTo({ top: element.scrollHeight });
  }, [composing]);
  const note = useRef<HTMLDivElement>(null);
  const locked = thread.canRespondOnceReopened;
  // eslint-disable-next-line no-restricted-syntax -- moves the DOM's focus, outside React, before the browser drops it: from the composer being hidden to the note in its place, so typing on isn't taken as shortcuts.
  useLayoutEffect(() => {
    if (locked && composer.current?.contains(document.activeElement)) note.current?.focus();
  }, [locked]);
  const addMe = useAddMe(thread.channelId, thread.id);
  // Set when the viewer adds themself, until the composer, or the note, has taken focus.
  const addingMe = useRef(false);
  function addSelf() {
    addingMe.current = true;
    addMe.mutate(undefined, {
      onError: () => {
        addingMe.current = false;
      },
    });
  }
  const { canAddSelf } = thread;
  // eslint-disable-next-line no-restricted-syntax -- moves the DOM's focus, outside React: from Add me to this Thread, which has gone, to the composer in its place, or on a Resolved thread to the note.
  useEffect(() => {
    if (canAddSelf || !addingMe.current) return;
    addingMe.current = false;
    if (locked) note.current?.focus();
    else document.getElementById(COMPOSER_ID)?.focus();
  }, [canAddSelf, locked]);
  const renderMention = outsideMentions(thread, shareTrigger);
  const laptop = useLaptop();
  /**
   * Back to the Thread: folds the composer, and puts a phone's keyboard away with it. At
   * laptop width, tablets included, nothing folds, so focus stays where it is.
   */
  function foldComposer() {
    if (laptop) return;
    setComposing(false);
    const active = document.activeElement;
    if (active instanceof HTMLElement && composer.current?.contains(active)) active.blur();
  }
  // What a Thread delete takes with it: other people's text, not placeholders. Unknown
  // until the Thread Responses load.
  const othersResponseCount = responses.isSuccess
    ? list.filter((r) => !r.isDeleted && r.author.staffId !== staffMemberId).length
    : undefined;
  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: not a control; a tap or swipe on the Thread only folds the phone's composer, which the keyboard never needs */}
      <div
        ref={scroller}
        onScroll={(event) => {
          atBottom.current = isAtBottom(event.currentTarget);
        }}
        // A tap or a swipe, not any scroll: a live arrival scrolls it too.
        onClick={foldComposer}
        onTouchMove={foldComposer}
        className="min-h-0 flex-1 overflow-auto px-4 py-4 md:px-5"
      >
        {/* The frame sets the reading column: none in the side panel, 46rem in the modal. */}
        <div className="mx-auto max-w-(--reading-width)">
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
              <ThreadNumber number={thread.number} size="view" />
              {thread.title}
            </h2>
            <RichTextView
              doc={thread.body}
              mentionNames={thread.mentionNames}
              renderMention={renderMention}
              className="mt-2"
            />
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
              thread={thread}
              channel={channel}
              renderMention={renderMention}
              responses={list}
              news={news}
              scrollToId={scrollToResponseId}
            />
          )}
        </div>
      </div>
      {canAddSelf ? (
        <div className="shrink-0 border-t px-4 py-3 md:px-5">
          <div className="mx-auto max-w-(--reading-width)">
            {/* Pending until the Thread has refetched, so it can't be pressed twice. */}
            {thread.resolvedAt ? (
              <LockedAddMeNotice
                resolvedByName={thread.resolvedByName}
                adding={addMe.isPending}
                onAdd={addSelf}
              />
            ) : (
              <AddMeNotice channelName={channel?.name} adding={addMe.isPending} onAdd={addSelf} />
            )}
            {addMe.isError ? <FormError className="mt-2">{addMe.error.message}</FormError> : null}
          </div>
        </div>
      ) : (thread.canRespond || locked) && staffMemberId ? (
        // biome-ignore lint/a11y/noStaticElementInteractions: hears focus arriving in the composer inside it; not a control itself
        <div
          ref={composer}
          // The editor only: unfolding for Send would move it from under the finger.
          onFocus={(event) => {
            if (event.target.closest('[data-slot="rich-text-editor"]')) setComposing(true);
          }}
          className="max-h-[50%] shrink-0 overflow-auto border-t px-4 py-3 md:px-5"
        >
          <div className="mx-auto max-w-(--reading-width)">
            {locked && refusedAt === thread.resolvedAt ? (
              <FormError className="mb-2">
                Your Thread Response wasn’t sent, because the Thread was resolved first. What you
                wrote is kept for when it’s reopened.
              </FormError>
            ) : null}
            {/* Always there, so the note is announced when it arrives. */}
            <div role="status">
              {locked ? (
                <LockedNotice
                  ref={note}
                  resolvedByName={thread.resolvedByName}
                  canReopen={thread.canResolve}
                  reopening={reopening}
                  onReopen={onReopen}
                />
              ) : null}
            </div>
            {/* Hidden on a Resolved thread, never unmounted, so what was being written or
                attached when it was resolved is there again once it's reopened. */}
            <div hidden={locked}>
              <ThreadResponseComposer
                channelId={thread.channelId}
                channel={channel}
                threadId={thread.id}
                staffMemberId={staffMemberId}
                locked={locked}
                resting={!composing}
                onLocked={setRefusedAt}
                onSent={foldComposer}
              />
            </div>
          </div>
        </div>
      ) : null}
      {dialog === 'edit' ? (
        <EditThreadDialog thread={thread} channel={channel} onClose={() => setDialog('none')} />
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
