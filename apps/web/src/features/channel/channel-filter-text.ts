// The text in Browse channels' "Find a Channel" box, kept in step with `find` in the URL. The box
// is ahead of the URL while someone types: the URL is written once they pause or leave the box, and
// can catch up later still. So every change is marked, and when the URL moves on to one still on its
// way, the box keeps what it holds. Any other move (a link, or Back, even to an entry the box once
// wrote) puts the URL's text in the box.
import { browseRouteSearch } from '@ping/shared';
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useRef, useState } from 'react';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Marks a history entry as written by the box, with a number of its own for each write. */
    channelFilterWrite?: number;
  }
}

/**
 * How long typing has to pause before the URL is written. Safari refuses history writes after about
 * 100 in 30 seconds, and the router then stops updating the URL, so not every key can write.
 */
const PAUSE_MS = 400;

/** Where the URL is: the history entry, its text, and the write that made it, if the box did. */
type UrlEntry = { key: string | undefined; find: string; write: number | undefined };

/** What the box holds, the entry it last saw, and its writes the URL hasn't reached yet. */
type FilterBox = { text: string; entryKey: string | undefined; onTheirWay: number[] };

export const openBox = ({ key, find }: UrlEntry): FilterBox => ({
  text: find,
  entryKey: key,
  onTheirWay: [],
});

export const typeInBox = (box: FilterBox, text: string, write: number): FilterBox => ({
  ...box,
  text,
  onTheirWay: [...box.onTheirWay, write],
});

/** The box once the URL has moved to `entry`. */
export function followUrl(box: FilterBox, entry: UrlEntry): FilterBox {
  const arrived = entry.write === undefined ? -1 : box.onTheirWay.indexOf(entry.write);
  if (arrived === -1) return openBox(entry);
  // The writes before it were overtaken, and will never arrive.
  return { ...box, entryKey: entry.key, onTheirWay: box.onTheirWay.slice(arrived + 1) };
}

/**
 * The text in the box, a way to change it, and a way to write it to the URL without waiting for a
 * pause. The box does that as it loses focus, so a link clicked straight after typing leaves the
 * text behind for Back.
 */
export function useChannelFilterText(): [
  text: string,
  change: (text: string) => void,
  writeNow: () => void,
] {
  const { history } = useRouter();
  const navigate = useNavigate({ from: '/browse' });
  // All read from one location, so the entry's text and its write always belong together.
  const { pathname, search, state } = useLocation();
  const entry: UrlEntry = {
    key: state.__TSR_key,
    find: browseRouteSearch.parse(search).find ?? '',
    write: state.channelFilterWrite,
  };
  const [box, setBox] = useState(() => openBox(entry));
  // On the way to another page, the box stays as it is until this one goes.
  if (pathname === '/browse' && entry.key !== box.entryKey) setBox(followUrl(box, entry));

  const waiting = useRef<{ timer: number; write: () => void } | null>(null);
  const writeNow = () => {
    if (!waiting.current) return;
    const { timer, write } = waiting.current;
    window.clearTimeout(timer);
    waiting.current = null;
    write();
  };

  const writeUrl = (text: string, write: number) => {
    void navigate({
      search: (prev) => ({ ...prev, find: text.trim() === '' ? undefined : text }),
      // Typing adds no Back step.
      replace: true,
      resetScroll: false,
      state: { channelFilterWrite: write },
    });
  };

  const change = (text: string) => {
    const write = Math.random();
    setBox((current) => typeInBox(current, text, write));
    if (waiting.current) window.clearTimeout(waiting.current.timer);
    const typedAt = history.location.state.__TSR_key;
    waiting.current = {
      timer: window.setTimeout(writeNow, PAUSE_MS),
      write: () => {
        // A link or Back since then has the last word, and may have left the page.
        if (history.location.state.__TSR_key === typedAt) writeUrl(text, write);
      },
    };
  };

  return [box.text, change, writeNow];
}
