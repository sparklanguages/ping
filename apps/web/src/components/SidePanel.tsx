// A panel on the right of the main area that can expand into a modal, such as the Thread
// view (screens.md › Thread view; DESIGN.md › Layout).
//
// - Side panel (laptop): the Staff member drags its left edge, or focuses the edge and uses
//   the arrow keys, and the width is kept in this browser. Copies SidebarResizeHandle's
//   behaviour. On a phone it covers the screen.
// - Modal: over the whole app, sidebar included, 40px in from the window and at most 64rem
//   wide, over the Modal backdrop with the Modal shadow. Esc or a click on the backdrop asks
//   it to collapse; whatever is open inside it (a menu, a dialog, the Mention picker) takes
//   Esc first.
//
// Both are one Base UI Dialog, always open, that only changes from non-modal to modal and
// restyles. Its popup never moves or remounts, so nothing inside (a composer's Attachments,
// where it's scrolled) is lost when the mode changes, and dialogs and menus opened inside
// stack above it. Its content keeps to a reading column with `max-w-(--reading-width)`:
// the whole panel, or 46rem in the modal.
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useRef,
  useState,
} from 'react';
import {
  Dialog,
  DialogOverlay,
  DialogOwnBackdrop,
  DialogPopup,
  DialogPortal,
} from '#/components/ui/dialog';
import { readStored, writeStored } from '#/lib/storage';
import { cn } from '#/lib/utils';

const WIDTH_KEY = 'ping-thread-panel-width';
const WIDTH = { initial: 480, min: 360, max: 800, step: 16 };

const clampWidth = (width: number) => Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, width)));

/** A press on the modal's backdrop, not on a toast, which floats above it. */
function isBackdropPress(details: { reason: string; event: Event }) {
  const target = details.event.target;
  return (
    details.reason === 'outside-press' &&
    !(target instanceof Element && target.closest('[data-slot="toast-viewport"]'))
  );
}

export function SidePanel({
  label,
  mode,
  initialFocus,
  onCollapse,
  children,
}: {
  /** The panel's accessible name, such as the Thread's title. */
  label: string;
  mode: 'panel' | 'modal';
  /** What takes focus when it opens as a modal, such as its Collapse button. */
  initialFocus: RefObject<HTMLElement | null>;
  /** Esc or a click on the backdrop, while it's a modal. */
  onCollapse(): void;
  children: ReactNode;
}) {
  const [width, setWidthState] = useState(() =>
    clampWidth(Number(readStored(WIDTH_KEY)) || WIDTH.initial),
  );
  function setWidth(next: number) {
    const clamped = clampWidth(next);
    writeStored(WIDTH_KEY, String(clamped));
    setWidthState(clamped);
  }
  const slot = useRef<HTMLDivElement>(null);
  const expanded = mode === 'modal';
  // Read once, when the panel opens: a Thread opened expanded focuses its Collapse button,
  // one opened in the side panel leaves focus where it was.
  const [openFocus] = useState(() => (expanded ? initialFocus : false));

  return (
    <div
      ref={slot}
      style={{ '--panel-width': `${width}px` } as CSSProperties}
      className={cn(
        'relative flex min-h-0 flex-col bg-background max-md:fixed max-md:inset-0 max-md:z-40 md:shrink-0',
        // Expanded, the modal leaves the panel's place to the feed.
        expanded ? 'md:w-0' : 'md:w-(--panel-width) md:max-w-[60%] md:border-l',
      )}
    >
      {expanded ? null : <ResizeHandle width={width} setWidth={setWidth} />}
      <Dialog
        open
        modal={expanded}
        disablePointerDismissal={!expanded}
        onOpenChange={(open, details) => {
          if (!expanded || open) return;
          if (details.reason === 'escape-key' || isBackdropPress(details)) onCollapse();
        }}
      >
        <DialogPortal container={slot} className="flex min-h-0 flex-1 flex-col">
          {/* Before the popup, so adding it never moves the popup. */}
          {expanded ? <DialogOverlay /> : null}
          <DialogPopup
            // The side panel is a region of the page; only the modal is a dialog.
            role={expanded ? 'dialog' : 'region'}
            aria-label={label}
            initialFocus={openFocus}
            finalFocus={false}
            className={cn(
              'flex min-h-0 flex-col bg-background outline-none',
              expanded
                ? 'fixed inset-10 z-50 mx-auto max-w-[64rem] overflow-hidden rounded-xl shadow-xl ring-1 ring-foreground/5 [--reading-width:46rem] dark:ring-foreground/10'
                : 'flex-1 [--reading-width:none]',
            )}
          >
            {/* In the side panel, the Thread's own dialogs (Edit, Delete, Resolve) dim the
                page; over the modal, its backdrop already does. */}
            <DialogOwnBackdrop value={!expanded}>{children}</DialogOwnBackdrop>
          </DialogPopup>
        </DialogPortal>
      </Dialog>
    </div>
  );
}

/** The panel's left edge. Dragging left widens it, so the arrow keys follow the edge. */
function ResizeHandle({ width, setWidth }: { width: number; setWidth(width: number): void }) {
  const drag = useRef<{ x: number; width: number } | null>(null);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const next = {
      ArrowLeft: width + WIDTH.step,
      ArrowRight: width - WIDTH.step,
      Home: WIDTH.max,
      End: WIDTH.min,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setWidth(next);
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a focusable, adjustable separator has no native element; <hr> can't take focus or a value
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuenow={width}
      aria-valuemin={WIDTH.min}
      aria-valuemax={WIDTH.max}
      tabIndex={0}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
      }}
      onPointerMove={(event) => {
        if (drag.current) setWidth(drag.current.width - (event.clientX - drag.current.x));
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onDoubleClick={() => setWidth(WIDTH.initial)}
      onKeyDown={onKeyDown}
      className="absolute inset-y-0 -left-1.5 z-10 hidden w-3 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:transition-colors hover:after:bg-ring focus-visible:after:bg-ring md:block"
    />
  );
}
