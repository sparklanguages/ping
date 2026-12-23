// Emails about who is an Admin (product.md › Staff members and roles). They name people,
// never addresses. The Admin who made the change gets one too, in case it wasn't them.
import { type MailMessage, plainMessage } from './email';
import { forgotPasswordLink } from './password-reset';

/** What happened: someone invited as an Admin, made an Admin, or made a Member again. */
export type AdminChange = 'invited' | 'promoted' | 'demoted';

type Person = { id: string; name: string };

const SUBJECT: Record<AdminChange, string> = {
  invited: 'Someone was invited to Ping as an Admin',
  promoted: 'Someone was made a Ping Admin',
  demoted: 'Someone is no longer a Ping Admin',
};

/** What happened, for someone who is neither the actor nor the person it happened to. */
function whatHappened(change: AdminChange, actor: Person, person: Person): string {
  if (change === 'invited') return `${actor.name} invited ${person.name} to Ping as an Admin.`;
  if (change === 'promoted') return `${actor.name} made ${person.name} a Ping Admin.`;
  return actor.id === person.id
    ? `${actor.name} is no longer a Ping Admin. They made themself a Member.`
    : `${actor.name} made ${person.name} a Member. They’re no longer a Ping Admin.`;
}

/** One recipient's email about a change to who is an Admin. */
export function adminChangeNotice(input: {
  to: { id: string; email: string };
  change: AdminChange;
  actor: Person;
  person: Person;
  appUrl: string;
}): MailMessage {
  const { to, change, actor, person } = input;
  const paragraphs =
    to.id === actor.id
      ? [
          'This was done from your Ping account:',
          whatHappened(change, actor, person),
          `If it wasn’t you, reset your password now and tell the other Admins: ${forgotPasswordLink(input.appUrl)}`,
        ]
      : change === 'demoted' && to.id === person.id
        ? [
            `${actor.name} made you a Member in Ping. You’re no longer an Admin.`,
            'If this wasn’t agreed, talk to the other Admins.',
          ]
        : [whatHappened(change, actor, person), 'If this wasn’t agreed, talk to the other Admins.'];
  return plainMessage({ to: to.email, subject: SUBJECT[change], paragraphs });
}
