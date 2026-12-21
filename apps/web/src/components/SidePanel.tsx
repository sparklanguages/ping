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
// The content is rendered once, into an element of its own that moves between the two
// frames, so switching never remounts it: a composer keeps its Attachments, and scroll
// areas and focus are put back where they were. Its content keeps to a reading column with
// `max-w-(--reading-width)`: the whole panel, or 46rem in the modal.
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Dialog, DialogContent } from '#/components/ui/dialog';
import { readStored, writeStored } from '#/lib/storage';

const WIDTH_KEY = 'ping-thread-panel-width';
const WIDTH = { initial: 480, min: 360, max: 800, step: 16 };

const clampWidth = (width: number) => Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, width)));

/** A press outside the modal, except on a toast, which floats above it. */
function isBackdropPress(details: { reason: string; event: Event }) {
  const target = details.event.target;
  return (
    details.reason === 'outside-press' &&
    !(target instanceof Element && target.closest('[data-slot="toast-viewport"]'))
  );
}

/**
 * The element the content lives in, moved between frames. Moving an element blurs what's
 * focused in it and scrolls its scroll areas back to the top, so leaving a frame notes
 * both, and joining the next puts them back.
 */
function createContentHost() {
  const element = document.createElement('div');
  element.className = 'flex min-h-0 flex-1 flex-col';
  let focused: HTMLElement | null = null;
  let scrolled: [Element, number][] = [];
  return {
    element,
    leave() {
      const active = document.activeElement;
      focused = active instanceof HTMLElement && element.contains(active) ? active : null;
      scrolled = [...element.querySelectorAll('*')].flatMap((node) =>
        node.scrollTop > 0 ? [[node, node.scrollTop] as [Element, number]] : [],
      );
    },
    join(frame: HTMLElement) {
      if (element.parentElement === frame) return;
      frame.append(element);
      for (const [node, top] of scrolled) node.scrollTop = top;
      focused?.focus({ preventScroll: true });
      scrolled = [];
      focused = null;
    },
  };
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
  const [host] = useState(createContentHost);
  // A frame takes the content when it mounts, and notes its focus and scroll before it goes,
  // while the content is still in place.
  const frame = useCallback(
    (element: HTMLDivElement) => {
      host.join(element);
      return () => host.leave();
    },
    [host],
  );
  const slot = <div ref={frame} className="flex min-h-0 flex-1 flex-col" />;

  return (
    <>
      {createPortal(children, host.element)}
      {mode === 'modal' ? (
        <Dialog
          open
          onOpenChange={(open, details) => {
            if (!open && (details.reason === 'escape-key' || isBackdropPress(details))) {
              onCollapse();
            }
          }}
        >
          <DialogContent
            aria-label={label}
            initialFocus={initialFocus}
            // The side panel that replaces it puts focus back on its Expand button.
            finalFocus={false}
            className="inset-10 mx-auto flex w-auto max-w-[64rem] translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden bg-background p-0 text-base text-foreground [--reading-width:46rem] sm:max-w-[64rem]"
          >
            {slot}
          </DialogContent>
        </Dialog>
      ) : (
        <section
          aria-label={label}
          style={{ '--panel-width': `${width}px` } as CSSProperties}
          className="relative flex min-h-0 flex-col bg-background [--reading-width:none] max-md:fixed max-md:inset-0 max-md:z-40 md:w-(--panel-width) md:max-w-[60%] md:shrink-0 md:border-l"
        >
          <ResizeHandle width={width} setWidth={setWidth} />
          {slot}
        </section>
      )}
    </>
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
