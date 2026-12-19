import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buttonVariants } from '#/components/ui/button';

/** A screen that only says something, with a title, a note and the way on. */
export function ScreenMessage({
  title,
  note,
  role,
  children,
}: {
  title: string;
  note: string;
  role?: 'alert';
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      className="mx-auto my-16 grid max-w-md justify-items-center gap-3 px-6 text-center"
    >
      <h1 className="text-xl font-bold">{title}</h1>
      <p className="text-muted-foreground">{note}</p>
      {children}
    </div>
  );
}

/** A not-found screen, with the way back home. */
export function NotFound({ title, note }: { title: string; note: string }) {
  return (
    <ScreenMessage title={title} note={note}>
      <Link className={buttonVariants({ variant: 'outline' })} to="/">
        Back to your Channels
      </Link>
    </ScreenMessage>
  );
}

/** A path the app doesn't know. */
export function PageNotFound() {
  return <NotFound title="Page not found" note="Check the link." />;
}
