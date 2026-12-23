import {
  type ChangeEmailBody,
  type ChangeNameBody,
  changeEmailBody,
  changeNameBody,
  STAFF_NAME_MAX,
} from '@ping/shared';
import { revalidateLogic } from '@tanstack/react-form';
import { Link } from '@tanstack/react-router';
import { ChevronLeftIcon } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { showServerIssues, useAppForm } from '#/components/form';
import { FormError } from '../../components/FormError';
import { ApiError } from '../../lib/api-client';
import { authClient } from '../../lib/auth-client';
import { useChangeName, useRequestEmailChange } from './api';
import { SignedInUsername } from './SignedInUsername';

type Me = { id: string; name: string; email: string };

/**
 * The User settings page, from the avatar menu (screens.md › User settings): your display
 * name and your email. A new email takes effect only when you open the link sent to it.
 */
export function UserSettingsPage() {
  const { data: session, refetch: refetchSession } = authClient.useSession();
  return (
    <>
      <div className="sticky top-0 z-10 border-b bg-background px-4 py-2.5 md:px-5 md:py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {/* Phone only: the sidebar is the home screen, so this page needs a way back. */}
          <Link
            className="-ml-1 inline-flex shrink-0 items-center text-sm font-semibold text-primary md:hidden"
            to="/"
          >
            <ChevronLeftIcon aria-hidden="true" className="size-4" />
            Channels
          </Link>
          <h1 className="min-w-0 truncate text-lg font-bold">User settings</h1>
        </div>
      </div>
      {session ? (
        <div className="grid max-w-2xl gap-4 px-4 pt-4 pb-20 md:px-5">
          <SettingsSection title="Profile">
            <NameForm me={session.user} onNameChanged={() => void refetchSession()} />
          </SettingsSection>
          <SettingsSection title="Email">
            <p className="[overflow-wrap:anywhere]">
              Your email is <strong>{session.user.email}</strong>.
            </p>
            <EmailForm me={session.user} />
          </SettingsSection>
        </div>
      ) : null}
    </>
  );
}

function SettingsSection({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className="grid min-w-0 gap-3 rounded-lg border bg-background p-4"
    >
      <h2 id={headingId} className="text-base font-bold">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** `onNameChanged` is called after the name changes: the session holds the name too. */
function NameForm({ me, onNameChanged }: { me: Me; onNameChanged(): void }) {
  const change = useChangeName(me.id);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [defaultValues] = useState<ChangeNameBody>(() => ({ name: me.name }));

  const form = useAppForm({
    formId: 'change-name',
    defaultValues,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: changeNameBody },
    listeners: { onChange: () => setSaved(false) },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        await change.mutateAsync(changeNameBody.parse(value));
        setSaved(true);
        onNameChanged();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (!showServerIssues(formApi, error.issues)) setFormError(error.message);
      }
    },
  });

  return (
    <form.AppForm>
      <form.Form className="grid gap-3">
        <form.AppField name="name">
          {(field) => (
            <field.TextField
              label="Display name"
              maxLength={STAFF_NAME_MAX}
              autoComplete="name"
              description="How everyone in Ping sees you."
            />
          )}
        </form.AppField>
        {formError ? <FormError>{formError}</FormError> : null}
        <div className="flex items-center gap-3">
          <form.SubmitButton pending="Saving…">Save name</form.SubmitButton>
          {saved ? (
            <p className="text-small text-muted-foreground" role="status">
              Saved.
            </p>
          ) : null}
        </div>
      </form.Form>
    </form.AppForm>
  );
}

const emailDefaults: ChangeEmailBody = { email: '', currentPassword: '' };

function EmailForm({ me }: { me: Me }) {
  const request = useRequestEmailChange(me.id);
  const [formError, setFormError] = useState<string | null>(null);
  // The address a link went to, once one has.
  const [sentTo, setSentTo] = useState<string | null>(null);

  const form = useAppForm({
    formId: 'change-email',
    defaultValues: emailDefaults,
    validationLogic: revalidateLogic(),
    validators: { onDynamic: changeEmailBody },
    onSubmit: async ({ value, formApi }) => {
      setFormError(null);
      try {
        const body = changeEmailBody.parse(value);
        await request.mutateAsync(body);
        setSentTo(body.email);
        formApi.reset();
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (!showServerIssues(formApi, error.issues)) setFormError(error.message);
      }
    },
  });

  return (
    <form.AppForm>
      <form.Form className="grid gap-3">
        <form.AppField name="email">
          {(field) => (
            <field.TextField
              label="New email"
              type="email"
              autoComplete="email"
              description="We’ll send a link to the new address. Your email changes when you open it."
            />
          )}
        </form.AppField>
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
        {sentTo ? (
          <p className="text-small [overflow-wrap:anywhere]" role="status">
            Check <strong>{sentTo}</strong> for the link. It works once and lasts 1 hour. Until you
            open it, you sign in with {me.email}.
          </p>
        ) : null}
        <div>
          <form.SubmitButton variant="outline" pending="Sending…">
            Send link
          </form.SubmitButton>
        </div>
      </form.Form>
    </form.AppForm>
  );
}
