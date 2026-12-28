import {
  CHANNEL_DESCRIPTION_MAX,
  CHANNEL_NAME_MAX,
  type ChannelView,
  type DeleteChannelBody,
  deleteChannelBody,
  type ResolvePolicy,
  type UpdateChannelBody,
  updateChannelBody,
} from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { ArchiveIcon, ArchiveRestoreIcon, LockIcon, Trash2Icon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { showServerIssues, useAppForm } from '#/components/form';
import { Button } from '#/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog';
import { FormError } from '../../components/FormError';
import { ApiError } from '../../lib/api-client';
import {
  useArchiveChannel,
  useDeleteChannel,
  useLeaveChannel,
  useUnarchiveChannel,
  useUpdateChannel,
} from './api';
import { ChoiceCard } from './ChoiceCard';
import { leaveDeletedChannel } from './leave-deleted-channel';
import { SPARK_CHANNEL_CHOSEN_BY, SPARK_CHANNEL_HINT, SPARK_CHANNEL_LABEL } from './spark-channel';

type Props = { channel: ChannelView; onClose(): void };

/** Which dialog shows: the settings, or one of the confirmations that replace them. */
type Step = 'settings' | 'make-private' | 'archive' | 'leave' | 'delete';

/** The settings only a Channel admin changes in this form. */
const CHANNEL_ADMIN_FIELDS = ['name', 'description', 'resolvePolicy'] as const;

const EDITS_LOST_MESSAGE =
  'You’re no longer a Channel admin here, so your changes to the other settings weren’t saved.';

const RESOLVE_CHOICES: Record<ResolvePolicy, { title: string; hint: string }> = {
  any_member: {
    title: 'Any Channel member',
    hint: 'Anyone in the Channel can resolve and reopen its Threads.',
  },
  author_and_channel_admins: {
    title: 'Thread author and Channel admins',
    hint: 'Only the person who started a Thread, or a Channel admin.',
  },
};

/**
 * Channel settings (product.md › Channels), for everyone who can read the Channel: name,
 * description, "Who can resolve threads?", visibility and, for a Public channel, whether it's
 * a Spark channel. Its Channel admins change the first four and can turn a Public channel
 * Private, which offers no way back. Only a company Admin chooses the Spark setting, and one
 * who isn't Channel admin changes nothing else. Everyone else, and everyone in an Archived
 * channel, only reads them. Below sit Archive or Unarchive, for whoever may, Leave, for
 * members, and Delete, for company Admins.
 */
export function ChannelSettingsDialog({ channel, onClose }: Props) {
  const [step, setStep] = useState<Step>('settings');
  const back = () => setStep('settings');
  // Here, not in ChannelActions: once it's unarchived the view below would turn editable
  // and remount them, losing the close on success.
  const unarchive = useUnarchiveChannel(channel.id);
  // Settings don't change in an Archived channel, nor while it's being unarchived.
  const changeable = !channel.isArchived && !unarchive.isPending && !unarchive.isSuccess;
  const editable = channel.isChannelAdmin && changeable;
  const canSetSparkChannel = channel.can.setSparkChannel && changeable;

  // Kept while a confirmation shows, so Back returns to the same edits.
  const update = useUpdateChannel(channel.id);
  // A failure no field explains: the network, or a refusal.
  const [formError, setFormError] = useState<string | null>(null);
  const defaultValues: UpdateChannelBody = {
    name: channel.name,
    description: channel.description,
    resolvePolicy: channel.resolvePolicy,
    isSparkChannel: channel.isSparkChannel,
  };
  const form = useAppForm({
    formId: 'channel-settings',
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: updateChannelBody },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        // The Spark setting goes only once touched, so saving never undoes someone else's newer
        // choice, and only while it shows, in case the Channel has turned Private since.
        const { isSparkChannel, ...others } = value;
        const touched = canSetSparkChannel && formApi.getFieldMeta('isSparkChannel')?.isDirty;
        const newSpark = touched ? isSparkChannel : undefined;
        // Someone removed their Channel admin role while they were editing. Say so rather than
        // close as if it had saved, and drop those edits so saving again works.
        if (!editable) {
          const lost = CHANNEL_ADMIN_FIELDS.filter((name) => formApi.getFieldMeta(name)?.isDirty);
          if (lost.length > 0) {
            for (const name of lost) formApi.resetField(name);
            setFormError(EDITS_LOST_MESSAGE);
            return;
          }
        }
        // A company Admin who isn't Channel admin may send nothing else, so untouched there's
        // nothing to save.
        if (!editable && newSpark === undefined) return onClose();
        const change = editable
          ? { ...others, isSparkChannel: newSpark }
          : { isSparkChannel: newSpark };
        await update.mutateAsync(updateChannelBody.parse(change));
        onClose();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (!showServerIssues(formApi, error.issues)) setFormError(error.message);
      }
    },
  });

  if (step === 'make-private') {
    return <MakePrivateDialog channel={channel} onClose={onClose} onBack={back} />;
  }
  if (step === 'archive') {
    return <ArchiveDialog channel={channel} onDone={onClose} onBack={back} />;
  }
  if (step === 'leave') {
    return <LeaveDialog channel={channel} onDone={onClose} onBack={back} />;
  }
  if (step === 'delete') {
    return <DeleteDialog channel={channel} onBack={back} />;
  }

  const sparkField = (
    <form.AppField name="isSparkChannel">
      {(field) => <field.CheckboxField label={SPARK_CHANNEL_LABEL} hint={SPARK_CHANNEL_HINT} />}
    </form.AppField>
  );
  const saveOrCancel = (
    <DialogFooter>
      <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
      <form.SubmitButton pending="Saving…">Save</form.SubmitButton>
    </DialogFooter>
  );
  const actions = (
    <ChannelActions channel={channel} unarchive={unarchive} onDone={onClose} onConfirm={setStep} />
  );
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {/* Taller than a phone, so it scrolls. */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {editable ? (
          <form.AppForm>
            <form.Form className="grid gap-5">
              <DialogHeader>
                <DialogTitle>Channel settings</DialogTitle>
              </DialogHeader>
              <form.AppField name="name">
                {(field) => (
                  <field.TextField label="Name" maxLength={CHANNEL_NAME_MAX} autoComplete="off" />
                )}
              </form.AppField>
              <form.AppField name="description">
                {(field) => (
                  <field.TextareaField
                    label="Description"
                    maxLength={CHANNEL_DESCRIPTION_MAX}
                    rows={3}
                  />
                )}
              </form.AppField>
              <form.AppField name="resolvePolicy">
                {(field) => (
                  <field.RadioGroupField legend="Who can resolve threads?">
                    <ChoiceCard value="any_member" {...RESOLVE_CHOICES.any_member} />
                    <ChoiceCard
                      value="author_and_channel_admins"
                      {...RESOLVE_CHOICES.author_and_channel_admins}
                    />
                  </field.RadioGroupField>
                )}
              </form.AppField>
              <VisibilitySection channel={channel}>
                {channel.visibility === 'public' ? (
                  <Button variant="outline" onClick={() => setStep('make-private')}>
                    <LockIcon aria-hidden="true" />
                    Make Private…
                  </Button>
                ) : null}
              </VisibilitySection>
              {canSetSparkChannel ? (
                sparkField
              ) : channel.isSparkChannel ? (
                <dl className="text-sm">
                  <ReadOnlySparkChannel />
                </dl>
              ) : null}
              {formError ? <FormError>{formError}</FormError> : null}
              {actions}
              {saveOrCancel}
            </form.Form>
          </form.AppForm>
        ) : canSetSparkChannel ? (
          <form.AppForm>
            <form.Form className="grid gap-5">
              <DialogHeader>
                <DialogTitle>Channel settings</DialogTitle>
                <DialogDescription>
                  As an Admin you can choose whether it’s a Spark channel. Only its Channel admins
                  can change the rest.
                </DialogDescription>
              </DialogHeader>
              <ReadOnlySettings channel={channel} />
              {sparkField}
              {formError ? <FormError>{formError}</FormError> : null}
              {actions}
              {saveOrCancel}
            </form.Form>
          </form.AppForm>
        ) : (
          <div className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Channel settings</DialogTitle>
              {channel.isArchived ? (
                <DialogDescription>
                  It’s Archived, so its settings can’t change until it’s unarchived.
                </DialogDescription>
              ) : (
                <DialogDescription>
                  {channel.isSparkChannel
                    ? 'Only its Channel admins can change these, and only Admins choose Spark channels.'
                    : 'Only its Channel admins can change these.'}
                </DialogDescription>
              )}
            </DialogHeader>
            <ReadOnlySettings channel={channel}>
              {channel.isSparkChannel ? <ReadOnlySparkChannel /> : null}
            </ReadOnlySettings>
            {actions}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Close</DialogClose>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** That it's a Spark channel, as a row of text in a list of settings. */
function ReadOnlySparkChannel() {
  return (
    <div className="grid gap-1">
      <dt className="font-semibold">{SPARK_CHANNEL_LABEL}</dt>
      <dd className="text-muted-foreground">{SPARK_CHANNEL_CHOSEN_BY}</dd>
    </div>
  );
}

/** The settings as text, for anyone who can't change them. Its children are further rows. */
function ReadOnlySettings({ channel, children }: { channel: ChannelView; children?: ReactNode }) {
  const resolve = RESOLVE_CHOICES[channel.resolvePolicy];
  return (
    <dl className="grid gap-4 text-sm">
      <div className="grid gap-1">
        <dt className="font-semibold">Name</dt>
        <dd className="[overflow-wrap:anywhere]">{channel.name}</dd>
      </div>
      <div className="grid gap-1">
        <dt className="font-semibold">Description</dt>
        <dd className="whitespace-pre-line [overflow-wrap:anywhere]">
          {channel.description || <span className="text-muted-foreground">No description</span>}
        </dd>
      </div>
      <div className="grid gap-1">
        <dt className="font-semibold">Who can resolve threads?</dt>
        <dd>
          {resolve.title}
          <span className="block text-muted-foreground">{resolve.hint}</span>
        </dd>
      </div>
      <div className="grid gap-1">
        <dt className="font-semibold">Visibility</dt>
        <dd className="text-muted-foreground">{visibilityNote(channel)}</dd>
      </div>
      {children}
    </dl>
  );
}

function visibilityNote(channel: ChannelView): string {
  return channel.visibility === 'public'
    ? 'Public: any Staff member can find, read and join it.'
    : 'Private: only its members can find and read it, apart from Threads shared with other people. A Private channel can’t be made Public.';
}

/** The Visibility section of the editable settings, with room for Make Private…. */
function VisibilitySection({ channel, children }: { channel: ChannelView; children: ReactNode }) {
  return (
    <section className="grid gap-2" aria-labelledby="channel-visibility">
      <h3 id="channel-visibility" className="text-sm font-semibold">
        Visibility
      </h3>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-sm text-muted-foreground">{visibilityNote(channel)}</p>
        {children}
      </div>
    </section>
  );
}

/**
 * Archive or Unarchive, for whoever the server allows, Leave, for members, and Delete, for
 * company Admins. All but Unarchive ask first; Unarchive happens at once, as it only reopens
 * the Channel and Pings nobody.
 */
function ChannelActions({
  channel,
  unarchive,
  onDone,
  onConfirm,
}: {
  channel: ChannelView;
  unarchive: ReturnType<typeof useUnarchiveChannel>;
  onDone(): void;
  onConfirm(step: 'archive' | 'leave' | 'delete'): void;
}) {
  const canArchive = !channel.isArchived && channel.can.archive;
  const canUnarchive = channel.isArchived && channel.can.unarchive;
  if (!canArchive && !canUnarchive && !channel.isMember && !channel.can.delete) return null;
  return (
    <section className="grid gap-2 border-t pt-4" aria-label="Channel actions">
      <div className="flex flex-wrap gap-2">
        {canArchive ? (
          <Button variant="outline" onClick={() => onConfirm('archive')}>
            <ArchiveIcon aria-hidden="true" />
            Archive…
          </Button>
        ) : null}
        {canUnarchive ? (
          <Button
            variant="outline"
            disabled={unarchive.isPending}
            onClick={() => unarchive.mutate(undefined, { onSuccess: onDone })}
          >
            <ArchiveRestoreIcon aria-hidden="true" />
            {unarchive.isPending ? 'Unarchiving…' : 'Unarchive'}
          </Button>
        ) : null}
        {channel.isMember ? (
          <Button variant="outline" onClick={() => onConfirm('leave')}>
            Leave…
          </Button>
        ) : null}
        {channel.can.delete ? (
          <Button variant="destructive" onClick={() => onConfirm('delete')}>
            <Trash2Icon aria-hidden="true" />
            Delete…
          </Button>
        ) : null}
      </div>
      {unarchive.isError ? <FormError>{unarchive.error.message}</FormError> : null}
    </section>
  );
}

/** Turning a Channel Private can't be undone, and removes everyone else at once: ask first. */
function MakePrivateDialog({
  channel,
  onClose,
  onBack,
}: {
  channel: ChannelView;
  onClose(): void;
  onBack(): void;
}) {
  const update = useUpdateChannel(channel.id);
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Make {channel.name} Private?</DialogTitle>
          <DialogDescription>
            Only its {channel.memberCount} {channel.memberCount === 1 ? 'member' : 'members'} will
            be able to find and read it. Everyone else loses access at once, Threads shared with
            them included, with their Pings and everything they Saved in it. Members get a Ping
            saying it’s now Private. This can’t be undone.
          </DialogDescription>
        </DialogHeader>
        {update.isError ? <FormError>{update.error.message}</FormError> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onBack}>
            Back
          </Button>
          <Button
            variant="destructive"
            disabled={update.isPending}
            onClick={() => update.mutate({ visibility: 'private' }, { onSuccess: onClose })}
          >
            {update.isPending ? 'Making Private…' : 'Make Private'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type ConfirmProps = { channel: ChannelView; onDone(): void; onBack(): void };

/** Archive, after asking: it stops new activity, and starts a System thread that Pings members. */
function ArchiveDialog({ channel, onDone, onBack }: ConfirmProps) {
  const archive = useArchiveChannel(channel.id);
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onBack();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Archive {channel.name}?</DialogTitle>
          <DialogDescription>
            {channel.visibility === 'private'
              ? 'Its members can still read it. Threads shared with anyone else are hidden from them until it’s unarchived.'
              : 'Everyone can still read it.'}{' '}
            Nobody can start Threads, respond, react, edit, resolve, join or change its members or
            settings until it’s unarchived. Its members get a Ping for the System thread that
            announces it.
          </DialogDescription>
        </DialogHeader>
        {archive.isError ? <FormError>{archive.error.message}</FormError> : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button
            disabled={archive.isPending}
            onClick={() => archive.mutate(undefined, { onSuccess: onDone })}
          >
            {archive.isPending ? 'Archiving…' : 'Archive'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Leave, after asking: the server refuses the last active Channel admin, with a reason. */
function LeaveDialog({ channel, onDone, onBack }: ConfirmProps) {
  const navigate = useNavigate();
  const isPrivate = channel.visibility === 'private';
  const leave = useLeaveChannel({
    onLeft: () => {
      onDone();
      // A Private channel is gone once you leave, so move off it.
      if (isPrivate) void navigate({ to: '/browse' });
    },
  });
  return (
    <Dialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) onBack();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Leave {channel.name}?</DialogTitle>
          <DialogDescription>
            {isPrivate
              ? 'It’s Private, so once you leave you can only read Threads shared with you. A Channel admin has to add you back.'
              : 'It leaves your sidebar. It’s Public, so you can still read it and join again from Browse channels.'}
          </DialogDescription>
        </DialogHeader>
        {leave.isError ? <FormError>{leave.error.message}</FormError> : null}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button
            variant="destructive"
            disabled={leave.isPending}
            onClick={() => leave.mutate(channel)}
          >
            {leave.isPending ? 'Leaving…' : 'Leave'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Delete the Channel for good, after typing its name. The server compares the name, so one
 * renamed meanwhile isn't deleted by its old name. Deleting leaves the Channel's screens, and
 * this dialog with them.
 */
function DeleteDialog({ channel, onBack }: Omit<ConfirmProps, 'onDone'>) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const remove = useDeleteChannel(channel.id, {
    onDeleted: () => leaveDeletedChannel(router, queryClient, channel.id),
  });
  // A failure the field doesn't explain: the network, or a refusal.
  const [formError, setFormError] = useState<string | null>(null);
  const defaultValues: DeleteChannelBody = { name: '' };
  const form = useAppForm({
    formId: 'delete-channel',
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: deleteChannelBody },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        await remove.mutateAsync(deleteChannelBody.parse(value));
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
        if (!open) onBack();
      }}
    >
      <DialogContent>
        <form.AppForm>
          <form.Form className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Delete {channel.name}?</DialogTitle>
              <DialogDescription>
                Every Thread, Thread Response and Attachment in it is deleted, for everyone. This
                can’t be undone.
                {channel.isArchived ? null : ' To keep them readable, archive the Channel instead.'}
              </DialogDescription>
            </DialogHeader>
            <form.AppField name="name">
              {(field) => (
                <field.TextField
                  label={
                    <span>
                      Type <strong className="[overflow-wrap:anywhere]">{channel.name}</strong> to
                      confirm
                    </span>
                  }
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
              )}
            </form.AppField>
            {formError ? <FormError>{formError}</FormError> : null}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <form.SubmitButton variant="destructive" pending="Deleting…">
                Delete Channel
              </form.SubmitButton>
            </DialogFooter>
          </form.Form>
        </form.AppForm>
      </DialogContent>
    </Dialog>
  );
}
