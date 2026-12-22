import { RESOLVE_REASON_MAX, type ResolveThreadBody, resolveThreadBody } from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { useState } from 'react';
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
import { useResolveThread } from './api';

const defaultValues: ResolveThreadBody = { reason: '' };

/**
 * Resolve a Thread, after saying what that means (product.md › Resolve and reopen): it
 * closes the Thread for everyone, and posts a Thread Response that Pings the Channel. The
 * reason is optional. Every resolve goes through here.
 */
export function ResolveThreadDialog({
  channelId,
  threadId,
  onClose,
}: {
  channelId: string;
  threadId: string;
  onClose(): void;
}) {
  const resolve = useResolveThread(channelId, threadId);
  // A failure no field explains: the network, or a refusal.
  const [formError, setFormError] = useState<string | null>(null);

  const form = useAppForm({
    formId: 'resolve-thread',
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: resolveThreadBody },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        await resolve.mutateAsync(resolveThreadBody.parse(value));
        onClose();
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
      <DialogContent>
        <form.AppForm>
          <form.Form className="grid gap-5">
            <DialogHeader>
              <DialogTitle>Resolve this Thread?</DialogTitle>
              <DialogDescription>
                Resolving closes it for everyone, not just you. Everyone else following it gets a
                Ping saying you resolved it.
              </DialogDescription>
            </DialogHeader>
            <form.AppField name="reason">
              {(field) => (
                <field.TextareaField
                  label="Why is it resolved? (optional)"
                  maxLength={RESOLVE_REASON_MAX}
                  rows={3}
                />
              )}
            </form.AppField>
            {formError ? <FormError>{formError}</FormError> : null}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <form.SubmitButton pending="Resolving…">Resolve</form.SubmitButton>
            </DialogFooter>
          </form.Form>
        </form.AppForm>
      </DialogContent>
    </Dialog>
  );
}
