// A panel expanded into a modal over the whole app, sidebar included, such as the Thread
// view (screens.md › Thread view; DESIGN.md › Layout). It sits 40px in from the window
// and is at most 64rem wide, over the Modal backdrop with the Modal shadow. Esc or a
// click on the backdrop asks it to collapse; whatever is open inside it (a menu, a
// dialog, the Mention picker) takes Esc first. Its content keeps to a 46rem reading
// column with `max-w-(--reading-width)`.
import type { ReactNode, RefObject } from 'react';
import { Dialog, DialogContent } from '#/components/ui/dialog';

/** A press outside the modal, except on a toast, which floats above it. */
function isBackdropPress(details: { reason: string; event: Event }) {
  const target = details.event.target;
  return (
    details.reason === 'outside-press' &&
    !(target instanceof Element && target.closest('[data-slot="toast-viewport"]'))
  );
}

export function ModalPanel({
  label,
  initialFocus,
  onCollapse,
  children,
}: {
  /** The modal's accessible name, such as the Thread's title. */
  label: string;
  /** What takes focus when it opens, such as its Collapse button. */
  initialFocus: RefObject<HTMLElement | null>;
  onCollapse(): void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (!open && (details.reason === 'escape-key' || isBackdropPress(details))) onCollapse();
      }}
    >
      <DialogContent
        aria-label={label}
        initialFocus={initialFocus}
        // The panel that replaces it puts focus back on its Expand button.
        finalFocus={false}
        className="inset-10 mx-auto [--reading-width:46rem] flex w-auto max-w-[64rem] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden bg-background p-0 text-base text-foreground sm:max-w-[64rem]"
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}
