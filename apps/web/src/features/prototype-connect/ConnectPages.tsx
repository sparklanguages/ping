// PROTOTYPE, throwaway (sparklanguages/ping#273). The three pages an AI app's sign-in passes
// through. Better Auth's client adds the signed request in the address to each call, and
// follows the `{ redirect, url }` it answers with.
import { useQuery } from '@tanstack/react-query';
import { type SyntheticEvent, useState } from 'react';
import { AuthPage } from '#/components/AuthPage';
import { FormError } from '#/components/FormError';
import { Button } from '#/components/ui/button';
import { Input } from '#/components/ui/input';
import { authClient } from '#/lib/auth-client';

export const CONNECT_PATHS = {
  signIn: '/connect/sign-in',
  consent: '/connect/consent',
  confirmPassword: '/connect/confirm-password',
};

const START_AGAIN = 'This request has timed out. Start again from your AI app.';
type Answer = { redirect?: boolean; url?: string };

export function ConnectConsentPage() {
  const clientId = new URLSearchParams(window.location.search).get('client_id') ?? '';
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const session = authClient.useSession();
  const client = useQuery({
    queryKey: ['connect-client', clientId],
    queryFn: async () =>
      (
        await authClient.$fetch<{ client_name?: string; client_uri?: string }>(
          '/oauth2/public-client',
          { query: { client_id: clientId } },
        )
      ).data,
  });
  const name = client.data?.client_name ?? 'This AI app';

  async function answer(accept: boolean) {
    setBusy(true);
    const { error: refused } = await authClient.$fetch<Answer>('/oauth2/consent', {
      method: 'POST',
      body: { accept },
    });
    if (refused) {
      setBusy(false);
      setError(START_AGAIN);
    }
  }

  return (
    <AuthPage>
      <h1 className="text-xl font-bold">Connect {name} to Ping</h1>
      <p className="text-muted-foreground">
        {client.data?.client_uri} · signed in as {session.data?.user.email}
      </p>
      <ul className="grid list-disc gap-2 pl-5">
        <li>
          {name} can read every Channel you can, Private ones included. It can’t change anything.
        </li>
        <li>Use a company account only.</li>
        <li>What it reads goes to the company that runs it, and may leave the EU.</li>
        <li>Check its answers against the Thread.</li>
        <li>Don’t pass on what is in a Private channel.</li>
        <li>
          Ping records what your AI app searches for and which Threads it finds, without your name.
        </li>
      </ul>
      {error ? <FormError>{error}</FormError> : null}
      <Button size="lg" disabled={busy} onClick={() => void answer(true)}>
        I understand, connect
      </Button>
      <Button variant="link" disabled={busy} onClick={() => void answer(false)}>
        Cancel
      </Button>
    </AuthPage>
  );
}

export function ConnectConfirmPasswordPage() {
  const [error, setError] = useState<string | null>(null);
  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const password = new FormData(event.currentTarget).get('password');
    const confirmed = await fetch('/api/prototype-connect/confirm-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!confirmed.ok) {
      setError('That password isn’t right.');
      return;
    }
    const { error: refused } = await authClient.$fetch<Answer>('/oauth2/continue', {
      method: 'POST',
      body: { postLogin: true },
    });
    if (refused) setError(START_AGAIN);
  }
  return (
    <AuthPage>
      <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
        <h1 className="text-xl font-bold">Your password, again</h1>
        <p className="text-muted-foreground">
          You signed in a while ago. Enter your password to connect an AI app.
        </p>
        <label className="grid gap-1" htmlFor="connect-password">
          Password
          <Input
            id="connect-password"
            name="password"
            type="password"
            autoComplete="current-password"
            autoFocus
          />
        </label>
        {error ? <FormError>{error}</FormError> : null}
        <Button type="submit" size="lg">
          Continue
        </Button>
      </form>
    </AuthPage>
  );
}
