import {
  CHANNEL_DESCRIPTION_MAX,
  CHANNEL_NAME_MAX,
  type ChannelView,
  type CreateChannelBody,
  createChannelBody,
} from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useState } from 'react';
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
import { useCreateChannel } from './api';
import { ChoiceCard } from './ChoiceCard';
import { SPARK_CHANNEL_HINT, SPARK_CHANNEL_LABEL } from './spark-channel';

type Props = {
  /** Whether to offer the Spark channel tick box: to Admins. The server decides. */
  canChooseSpark: boolean;
  onClose(): void;
  onCreated(channel: ChannelView): void;
};

const defaultValues: CreateChannelBody = {
  name: '',
  description: '',
  visibility: 'public',
  isSparkChannel: false,
};

/**
 * Create channel: name, description, visibility and, for an Admin creating a Public channel,
 * whether it's a Spark channel (screens.md › Other flows).
 */
export function CreateChannelDialog({ canChooseSpark, onClose, onCreated }: Props) {
  const create = useCreateChannel();
  // A failure no field explains: the network, or a refusal.
  const [formError, setFormError] = useState<string | null>(null);

  const form = useAppForm({
    formId: 'create-channel',
    defaultValues,
    // Checked on submit, then again as the Staff member fixes each mistake. The server
    // checks again; this saves a round trip for the obvious mistakes.
    validationLogic: revalidateLogic(),
    validators: { onDynamic: createChannelBody },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        // value is the form's input; the schema's output is what gets sent (trimmed). The
        // Spark setting is left out for anyone who isn't offered it.
        const { isSparkChannel, ...others } = value;
        const input = canChooseSpark ? value : others;
        onCreated(await create.mutateAsync(createChannelBody.parse(input)));
      } catch (error) {
        // call() turns every failure into an ApiError; anything else is a bug, for Sentry.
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
      {/* Taller than a phone, so it scrolls. */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        <form.AppForm>
          <form.Form className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Create a Channel</DialogTitle>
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
            <form.AppField
              name="visibility"
              listeners={{
                // A Private channel is never a Spark channel, so the box is unticked.
                onChange: ({ value }) => {
                  if (value === 'private') form.setFieldValue('isSparkChannel', false);
                },
              }}
            >
              {(field) => (
                <field.RadioGroupField legend="Who can find it?">
                  <ChoiceCard
                    value="public"
                    title="Public"
                    hint="Any Staff member can find, read and join it."
                  />
                  <ChoiceCard
                    value="private"
                    title="Private"
                    hint="Only its members can find and read it, apart from Threads they share. It can’t be made Public later."
                  />
                </field.RadioGroupField>
              )}
            </form.AppField>
            {canChooseSpark ? (
              <form.Subscribe selector={(state) => state.values.visibility}>
                {(visibility) =>
                  visibility === 'public' ? (
                    <form.AppField name="isSparkChannel">
                      {(field) => (
                        <field.CheckboxField
                          label={SPARK_CHANNEL_LABEL}
                          hint={SPARK_CHANNEL_HINT}
                        />
                      )}
                    </form.AppField>
                  ) : null
                }
              </form.Subscribe>
            ) : null}
            {formError ? <FormError>{formError}</FormError> : null}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <form.SubmitButton pending="Creating…">Create channel</form.SubmitButton>
            </DialogFooter>
          </form.Form>
        </form.AppForm>
      </DialogContent>
    </Dialog>
  );
}
