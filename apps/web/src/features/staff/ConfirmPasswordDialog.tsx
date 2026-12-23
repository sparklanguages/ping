import { type ConfirmPasswordBody, confirmPasswordBody } from '@ping/shared';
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
import { SignedInUsername } from './SignedInUsername';

const defaultValues: ConfirmPasswordBody = { currentPassword: '' };

/**
 * Asks for your own password before an action that has nothing else to fill in, such as
 * making someone an Admin (product.md › Your password, again). `confirm` sends the action
 * with the password; the dialog closes once it succeeds.
 */
export function ConfirmPasswordDialog({
  title,
  description,
  action,
  pending,
  confirm,
  onClose,
}: {
  title: string;
  description: string;
  /** The button's label, and what it says while sending. */
  action: string;
  pending: string;
  confirm(body: ConfirmPasswordBody): Promise<unknown>;
  onClose(): void;
}) {
  const [formError, setFormError] = useState<string | null>(null);

  const form = useAppForm({
    formId: 'confirm-password',
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: confirmPasswordBody },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        await confirm(confirmPasswordBody.parse(value));
        onClose();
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
      <DialogContent>
        <form.AppForm>
          <form.Form className="grid gap-5">
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{description}</DialogDescription>
            </DialogHeader>
            <SignedInUsername />
            <form.AppField name="currentPassword">
              {(field) => (
                <field.TextField
                  label="Your password"
                  type="password"
                  autoComplete="current-password"
                  description="To check it’s you."
                />
              )}
            </form.AppField>
            {formError ? <FormError>{formError}</FormError> : null}
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <form.SubmitButton pending={pending}>{action}</form.SubmitButton>
            </DialogFooter>
          </form.Form>
        </form.AppForm>
      </DialogContent>
    </Dialog>
  );
}
