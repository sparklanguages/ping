import {
  EMPTY_RICH_TEXT,
  extractBodyText,
  type RichTextDoc,
  type ThreadResponseBody,
  type ThreadResponseView,
  type ThreadView,
  threadResponseBody,
  threadResponseCount,
  withCurrentMentionNames,
} from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useRef, useState } from 'react';
import { STILL_ATTACHING, useAttachingCount } from '#/components/attachments/AttachmentPicker';
import { showServerIssues, useAppForm } from '#/components/form';
import { RichTextView } from '#/components/rich-text/RichTextView';
import { Button } from '#/components/ui/button';
import { cn } from '#/lib/utils';
import { FormError } from '../../components/FormError';
import { ApiError } from '../../lib/api-client';
import { draftKey, readDraft, saveDraft } from '../../lib/drafts';
import { controlId } from '../../lib/form-issues';
import {
  useAddAttachment,
  useEditThreadResponse,
  useMentionCandidates,
  useSendThreadResponse,
} from './api';
import { Byline } from './Byline';
import {
  ContentMenu,
  ContentMenuCopyLink,
  ContentMenuDelete,
  ContentMenuEdit,
  ContentMenuSeparator,
  EditedMark,
} from './ContentMenu';
import { DeleteThreadResponseDialog } from './DeleteDialogs';
import { useMentionDialog } from './MentionDialog';
import type { outsideMentions } from './OutsideMention';
import { PostAttachments } from './PostAttachments';
import { Reactions } from './Reactions';
import { SaveThreadResponseButton } from './SaveButton';
import type { ThreadChannel } from './thread-channel';
import { useEditAdditions } from './use-edit-additions';
import type { WhatsNew } from './whats-new';

/**
 * Scrolls a search result's Thread Response into view once, when it first shows. Stable,
 * so React calls it on mount only, not on every render.
 */
function scrollIntoView(element: HTMLElement | null) {
  element?.scrollIntoView({ block: 'center' });
}

/** What each Thread Response needs from its Thread. */
type InThread = {
  thread: ThreadView;
  channel: ThreadChannel | undefined;
  /** How the Thread shows its Mentions (OutsideMention.tsx). */
  renderMention: ReturnType<typeof outsideMentions>;
};

/**
 * A Thread's Thread Responses, oldest first, with deleted ones as placeholders. Those new
 * since the viewer's Ping began sit under a "N new" divider and carry a Ping tint until
 * the Thread is Acknowledged; the divider and its count say it without colour.
 */
export function ThreadResponseList({
  thread,
  channel,
  renderMention,
  responses,
  news,
  scrollToId,
}: InThread & {
  responses: ThreadResponseView[];
  /** What's new since the viewer's Ping began. */
  news: WhatsNew;
  /** The Thread Response a search result opened, scrolled to and marked. */
  scrollToId?: string | undefined;
}) {
  if (responses.length === 0) return null;
  const { firstNewIndex, newResponseCount } = news;
  return (
    <section aria-label="Thread Responses" className="mt-5 border-t pt-4">
      <h3 className="text-small font-semibold text-muted-foreground">
        {threadResponseCount(responses.length)}
      </h3>
      <ol className="mt-3 grid gap-4">
        {responses.map((response, index) => {
          const isNew = firstNewIndex >= 0 && index >= firstNewIndex;
          const isTarget = response.id === scrollToId;
          return (
            <li
              key={response.id}
              id={`thread-response-${response.id}`}
              ref={isTarget ? scrollIntoView : undefined}
              className={cn(
                'scroll-mt-4',
                isTarget && '-mx-2 rounded-lg bg-primary/5 px-2 py-1.5 ring-1 ring-primary/30',
              )}
            >
              {index === firstNewIndex ? (
                <p className="mb-3 flex items-center gap-2 text-xs font-semibold text-ping">
                  <span aria-hidden="true" className="h-px flex-1 bg-ping/40" />
                  {newResponseCount} new
                  <span aria-hidden="true" className="h-px flex-1 bg-ping/40" />
                </p>
              ) : null}
              <div
                data-new={isNew ? '' : undefined}
                // A link's target is marked instead, on the whole item.
                className={cn(isNew && !isTarget && '-mx-2 rounded-lg bg-ping/5 px-2 py-1.5')}
              >
                <ThreadResponseItem
                  thread={thread}
                  channel={channel}
                  renderMention={renderMention}
                  response={response}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

type Mode = 'reading' | 'editing' | 'deleting';

function ThreadResponseItem({
  thread,
  channel,
  renderMention,
  response,
}: InThread & { response: ThreadResponseView }) {
  const { channelId } = thread;
  const [mode, setMode] = useState<Mode>('reading');
  if (response.isDeleted || !response.body) {
    return <p className="text-sm text-muted-foreground italic">Thread Response deleted</p>;
  }
  const hasActions = response.canEdit || response.canDelete;
  return (
    <article>
      <div className="flex items-center gap-2">
        <Byline author={response.author} at={response.createdAt} />
        <EditedMark edited={response.edited} />
        {mode === 'reading' ? (
          <div className="ml-auto flex items-center">
            {thread.isAdminView ? null : (
              <SaveThreadResponseButton
                response={{
                  id: response.id,
                  channelId,
                  threadId: response.threadId,
                  authorName: response.author.name,
                }}
                isSaved={response.isSaved}
              />
            )}
            <ContentMenu label="Thread Response actions">
              <ContentMenuCopyLink
                channelId={channelId}
                threadId={response.threadId}
                responseId={response.id}
              />
              {hasActions ? <ContentMenuSeparator /> : null}
              {response.canEdit ? <ContentMenuEdit onClick={() => setMode('editing')} /> : null}
              {response.canDelete ? (
                <ContentMenuDelete onClick={() => setMode('deleting')} />
              ) : null}
            </ContentMenu>
          </div>
        ) : null}
      </div>
      {mode === 'editing' ? (
        <EditThreadResponseForm
          thread={thread}
          channel={channel}
          response={response}
          body={response.body}
          onDone={() => setMode('reading')}
        />
      ) : (
        <>
          <RichTextView
            doc={response.body}
            mentionNames={response.mentionNames}
            renderMention={renderMention}
            className="mt-1"
          />
          <PostAttachments
            channelId={channelId}
            threadId={response.threadId}
            attachments={response.attachments}
            removed={response.removedAttachments}
          />
          <Reactions
            channelId={channelId}
            threadId={response.threadId}
            threadResponseId={response.id}
            reactions={response.reactions}
            canReact={response.canReact}
          />
        </>
      )}
      {mode === 'deleting' ? (
        <DeleteThreadResponseDialog
          channelId={channelId}
          threadId={response.threadId}
          threadResponseId={response.id}
          onClose={() => setMode('reading')}
        />
      ) : null}
    </article>
  );
}

/** Edit a Thread Response in place. Only the latest text is kept. */
function EditThreadResponseForm({
  thread,
  channel,
  response,
  body,
  onDone,
}: Pick<InThread, 'thread' | 'channel'> & {
  response: ThreadResponseView;
  body: RichTextDoc;
  onDone(): void;
}) {
  const { channelId } = thread;
  const edit = useEditThreadResponse(channelId, response.threadId, response.id);
  const additions = useEditAdditions(thread, response.mentionNames);
  const addAttachment = useAddAttachment(channelId);
  const attaching = useAttachingCount();
  const [formError, setFormError] = useState<string | null>(null);
  // Start from each Mentioned person's current name, so saving writes it into the preview.
  // An edit adds Attachments to those already there.
  const [defaultValues] = useState<ThreadResponseBody>(() => ({
    body: withCurrentMentionNames(body, response.mentionNames),
    attachmentIds: [],
  }));
  const formId = `edit-thread-response-${response.id}`;
  const mentionDialog = useMentionDialog({
    channel,
    verb: 'save',
    editorId: controlId(formId, 'body'),
  });
  const form = useAppForm({
    formId,
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: threadResponseBody },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      if (attaching.isAttaching()) {
        setFormError(STILL_ATTACHING);
        return;
      }
      try {
        const input = threadResponseBody.parse(value);
        const saved = await mentionDialog.save((mentionChoices) =>
          edit.mutateAsync({ ...input, mentionChoices }),
        );
        if (saved) onDone();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (!showServerIssues(formApi, error.issues)) setFormError(error.message);
      }
    },
  });
  return (
    <form.AppForm>
      <form.Form className="mt-2 grid gap-3">
        <form.AppField name="body">
          {(field) => (
            <field.RichTextField
              label="Edit Thread Response"
              mentionCandidates={additions.mentionCandidates}
            />
          )}
        </form.AppField>
        {additions.canAttach ? (
          <form.AppField name="attachmentIds">
            {(field) => (
              <field.AttachmentsField
                add={addAttachment}
                onAddingChange={attaching.onAddingChange}
                alreadyAttached={response.attachments.length}
              />
            )}
          </form.AppField>
        ) : null}
        {formError ? <FormError>{formError}</FormError> : null}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onDone}>
            Cancel
          </Button>
          <form.SubmitButton pending="Saving…">Save</form.SubmitButton>
        </div>
      </form.Form>
      {mentionDialog.dialog}
    </form.AppForm>
  );
}

const COMPOSER_FORM_ID = 'send-thread-response';
/** The composer's editor, for putting focus in it. */
export const COMPOSER_ID = controlId(COMPOSER_FORM_ID, 'body');

/**
 * The resting composer on a phone: one line of the editor with Send beside it, plus any
 * Attachments already picked. Hidden with CSS, never unmounted, so nothing written or
 * attached is lost.
 */
const RESTING = [
  'max-md:grid-cols-[minmax(0,1fr)_auto] max-md:[&>*]:col-span-2',
  'max-md:[&>*:first-child]:col-span-1 max-md:[&>*:last-child]:col-span-1 max-md:[&>*:last-child]:col-start-2 max-md:[&>*:last-child]:row-start-1',
  'max-md:[&_[data-slot=field-label]]:sr-only max-md:[&_[data-slot=rich-text-toolbar]]:hidden max-md:[&_[role=listbox]]:hidden',
  'max-md:[&_.tiptap]:max-h-10 max-md:[&_.tiptap]:min-h-10 max-md:[&_.tiptap]:overflow-hidden',
  // The hidden label's words, shown in the editor while it's empty.
  "max-md:[&_.tiptap:has(>p:only-child>br.ProseMirror-trailingBreak:only-child)]:before:absolute max-md:[&_.tiptap:has(>p:only-child>br.ProseMirror-trailingBreak:only-child)]:before:text-muted-foreground max-md:[&_.tiptap:has(>p:only-child>br.ProseMirror-trailingBreak:only-child)]:before:content-['Thread_Response']",
  'max-md:[&_[data-slot=attachment-actions]]:hidden max-md:[&>[data-slot=field]:has([data-slot=attachment-picker]):not(:has(li,[data-slot=field-error]))]:hidden',
].join(' ');

/**
 * The composer at the bottom of a Thread (screens.md › Composer). It keeps one unsent
 * draft per Thread in this browser until it's sent or emptied. After sending, it starts
 * again empty.
 */
export function ThreadResponseComposer({
  channelId,
  channel,
  threadId,
  staffMemberId,
  locked,
  resting,
  onLocked,
  onSent,
}: {
  channelId: string;
  channel: ThreadChannel | undefined;
  threadId: string;
  staffMemberId: string;
  /** The Thread is Resolved: it's hidden, keeping what's written until it's reopened. */
  locked: boolean;
  /** Not in use: on a phone it folds to one line. A laptop shows it in full either way. */
  resting: boolean;
  /** A send was refused because the Thread was resolved first, at `resolvedAt`. */
  onLocked(resolvedAt: string): void;
  onSent(): void;
}) {
  // The editor takes its document once, so a fresh one follows each send.
  const [round, setRound] = useState(0);
  return (
    <ComposerForm
      key={round}
      channelId={channelId}
      channel={channel}
      threadId={threadId}
      draft={draftKey(staffMemberId, 'thread-response', threadId)}
      locked={locked}
      resting={resting}
      onLocked={onLocked}
      onSent={() => {
        setRound((n) => n + 1);
        onSent();
      }}
    />
  );
}

/** A saved draft, if it still passes the allowlist; a damaged one is dropped. */
function restoreDraft(key: string): RichTextDoc {
  const saved = readDraft<{ body?: unknown }>(key);
  const body = threadResponseBody.shape.body.safeParse(saved?.body);
  return body.success ? body.data : EMPTY_RICH_TEXT;
}

function ComposerForm({
  channelId,
  channel,
  threadId,
  draft,
  locked,
  resting,
  onLocked,
  onSent,
}: {
  channelId: string;
  channel: ThreadChannel | undefined;
  threadId: string;
  draft: string;
  locked: boolean;
  resting: boolean;
  /** A send was refused because the Thread was resolved first, at `resolvedAt`. */
  onLocked(resolvedAt: string): void;
  onSent(): void;
}) {
  const send = useSendThreadResponse(channelId, threadId, { onLocked });
  const mentionCandidates = useMentionCandidates(channelId).data ?? [];
  const addAttachment = useAddAttachment(channelId);
  // Attachments aren't kept in the draft.
  const attaching = useAttachingCount();
  const [formError, setFormError] = useState<string | null>(null);
  // A refused send's message would be wrong after a reopen; the Thread says it meanwhile.
  if (locked && formError) setFormError(null);
  // Restored once, when the composer opens.
  const [defaultValues] = useState<ThreadResponseBody>(() => ({ body: restoreDraft(draft) }));
  // Once sent, a late debounced save mustn't bring the draft back.
  const sent = useRef(false);
  const mentionDialog = useMentionDialog({
    channel,
    verb: 'send',
    editorId: COMPOSER_ID,
  });
  const form = useAppForm({
    formId: COMPOSER_FORM_ID,
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: threadResponseBody },
    listeners: {
      onChangeDebounceMs: 400,
      onChange: ({ formApi }) => {
        if (sent.current) return;
        const { body } = formApi.state.values;
        const empty = extractBodyText(body as RichTextDoc).trim() === '';
        saveDraft(draft, empty ? null : { body });
      },
    },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      if (attaching.isAttaching()) {
        setFormError(STILL_ATTACHING);
        return;
      }
      try {
        const input = threadResponseBody.parse(value);
        const response = await mentionDialog.save((mentionChoices) =>
          send.mutateAsync({ ...input, mentionChoices }),
        );
        if (!response) return;
        sent.current = true;
        saveDraft(draft, null);
        onSent();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (!showServerIssues(formApi, error.issues)) setFormError(error.message);
      }
    },
  });
  return (
    <form.AppForm>
      <form.Form className={cn('grid gap-2', resting && RESTING)}>
        <form.AppField name="body">
          {(field) => (
            <field.RichTextField label="Thread Response" mentionCandidates={mentionCandidates} />
          )}
        </form.AppField>
        <form.AppField name="attachmentIds">
          {(field) => (
            <field.AttachmentsField
              add={addAttachment}
              onAddingChange={attaching.onAddingChange}
              onHold={locked}
            />
          )}
        </form.AppField>
        {formError ? <FormError>{formError}</FormError> : null}
        <div className="flex justify-end">
          <form.SubmitButton pending="Sending…">Send</form.SubmitButton>
        </div>
      </form.Form>
      {mentionDialog.dialog}
    </form.AppForm>
  );
}
