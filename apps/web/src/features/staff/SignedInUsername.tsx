import { authClient } from '../../lib/auth-client';

/**
 * Tells password managers whose password a form's "Your password" is. Without it, they
 * take the email typed above, which is someone else's or a new one, for the username. Put
 * it just before the password field. Nobody sees or reaches it.
 */
export function SignedInUsername() {
  const { data: session } = authClient.useSession();
  return (
    <input
      type="text"
      autoComplete="username"
      value={session?.user.email ?? ''}
      readOnly
      hidden
      aria-hidden="true"
      tabIndex={-1}
    />
  );
}
