import {
  EMPTY_RICH_TEXT,
  extractBodyText,
  type RichTextDoc,
  type StartThreadBody,
  startThreadBody,
  THREAD_TITLE_MAX,
  type ThreadView,
} from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useNavigate } from '@tanstack/react-router';
import { PlusIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { STILL_ATTACHING, useAttachingCount } from '#/components/attachments/AttachmentPicker';
import { showServerIssues, useAppForm } from '#/components/form';
import { Button } from '#/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog';
import { FormError } from '../../components/FormError';
import { ApiError } from '../../lib/api-client';
import { authClient } from '../../lib/auth-client';
import { draftKey, readDraft, saveDraft } from '../../lib/drafts';
import { controlId } from '../../lib/form-issues';
import { useAddAttachment, useMentionCandidates, useStartThread } from './api';
import { useMentionDialog } from './MentionDialog';
import type { ThreadChannel } from './thread-channel';

/**
 * + New Thread in the Channel bar, for everyone who can start one: the Channel page hides it
 * in an Archived channel, and in a Private one from people who aren't in it.
 */
export function StartThreadButton({
  channelId,
  channel,
}: {
  channelId: string;
  /** Undefined until the Channel has loaded. */
  channel: ThreadChannel | undefined;
}) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  return (
    <>
      <Button className="shrink-0" onClick={() => setOpen(true)}>
        <PlusIcon aria-hidden="true" />
        New Thread
      </Button>
      {open ? (
        <StartThreadDialog
          channelId={channelId}
          channel={channel}
          onClose={() => setOpen(false)}
          onStarted={(thread) => {
            setOpen(false);
            void navigate({
              to: '/channels/$channelId/threads/$threadId',
              params: { channelId, threadId: thread.id },
            });
          }}
        />
      ) : null}
    </>
  );
}

const FORM_ID = 'start-thread';

type Draft = { title: string; body: RichTextDoc };

const EMPTY: Draft = { title: '', body: EMPTY_RICH_TEXT };

/**
 * A saved draft, if it still has the composer's shape and its description passes the
 * allowlist. A damaged or out-of-date one is dropped rather than crashing the editor.
 */
function restoreDraft(key: string | null): Draft {
  const saved = key ? readDraft<{ title?: unknown; body?: unknown }>(key) : null;
  if (!saved || typeof saved.title !== 'string') return EMPTY;
  const body = startThreadBody.shape.body.safeParse(saved.body);
  return body.success ? { title: saved.title, body: body.data } : EMPTY;
}

const isEmpty = (draft: StartThreadBody) =>
  draft.title.trim() === '' && extractBodyText(draft.body as RichTextDoc) === '';

/**
 * The composer for a new Thread: a title and a rich-text description (screens.md ›
 * Composer). It keeps one unsent draft per Channel in this browser until it's sent or
 * emptied.
 */
function StartThreadDialog({
  channelId,
  channel,
  onClose,
  onStarted,
}: {
  channelId: string;
  channel: ThreadChannel | undefined;
  onClose(): void;
  onStarted(thread: ThreadView): void;
}) {
  const start = useStartThread(channelId);
  const mentionCandidates = useMentionCandidates(channelId).data ?? [];
  const addAttachment = useAddAttachment(channelId);
  // Attachments aren't kept in the draft: they're pending on the server, and swept if
  // never posted.
  const attaching = useAttachingCount();
  // A failure no field explains: the network, or a refusal.
  const [formError, setFormError] = useState<string | null>(null);
  const staffMemberId = authClient.useSession().data?.user.id;
  const key = staffMemberId ? draftKey(staffMemberId, 'new-thread', channelId) : null;
  // Restored once, when the composer opens.
  const [defaultValues] = useState<StartThreadBody>(() => restoreDraft(key));
  // Once sent, a late debounced save mustn't bring the draft back.
  const sent = useRef(false);

  const mentionDialog = useMentionDialog({
    channel,
    verb: 'start',
    editorId: controlId(FORM_ID, 'body'),
  });
  const form = useAppForm({
    formId: FORM_ID,
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: startThreadBody },
    listeners: {
      onChangeDebounceMs: 400,
      onChange: ({ formApi }) => {
        if (!key || sent.current) return;
        const { title, body } = formApi.state.values;
        saveDraft(key, isEmpty({ title, body }) ? null : { title, body });
      },
    },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      if (attaching.isAttaching()) {
        setFormError(STILL_ATTACHING);
        return;
      }
      try {
        const body = startThreadBody.parse(value);
        const thread = await mentionDialog.save((mentionChoices) =>
          start.mutateAsync({ ...body, mentionChoices }),
        );
        if (!thread) return;
        sent.current = true;
        if (key) saveDraft(key, null);
        onStarted(thread);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (!showServerIssues(formApi, error.issues)) setFormError(error.message);
      }
    },
  });

  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <form.AppForm>
          <form.Form className="grid grid-cols-[minmax(0,1fr)] gap-5">
            <DialogHeader>
              <DialogTitle>New Thread</DialogTitle>
            </DialogHeader>
            <form.AppField name="title">
              {(field) => (
                <field.TextField label="Title" maxLength={THREAD_TITLE_MAX} autoComplete="off" />
              )}
            </form.AppField>
            <form.AppField name="body">
              {(field) => (
                <field.RichTextField label="Description" mentionCandidates={mentionCandidates} />
              )}
            </form.AppField>
            <form.AppField name="attachmentIds">
              {(field) => (
                <field.AttachmentsField
                  add={addAttachment}
                  onAddingChange={attaching.onAddingChange}
                />
              )}
            </form.AppField>
            {formError ? <FormError>{formError}</FormError> : null}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <form.SubmitButton pending="Starting…">Start Thread</form.SubmitButton>
            </DialogFooter>
          </form.Form>
        </form.AppForm>
        {mentionDialog.dialog}
      </DialogContent>
    </Dialog>
  );
}
