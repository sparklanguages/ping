// The text in Browse channels' "Find a Channel" box, kept in step with `find` in the URL. The box
// is ahead of the URL while someone types: each key is written to the URL, which can catch up later
// and skip some. So every write is marked, and when the URL moves on to one still on its way, the
// box keeps what it holds. Any other move (a link, or Back, even to an entry the box once wrote)
// puts the URL's text in the box.
import { browseRouteSearch } from '@ping/shared';
import { useLocation, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Marks a history entry as written by the box, with a number of its own for each write. */
    channelFilterWrite?: number;
  }
}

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

/** The text in the box, and a way to change it, which writes it to the URL. */
export function useChannelFilterText(): [text: string, change: (text: string) => void] {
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

  const change = (text: string) => {
    const write = Math.random();
    setBox((current) => typeInBox(current, text, write));
    void navigate({
      search: (prev) => ({ ...prev, find: text.trim() === '' ? undefined : text }),
      // One Back leaves the page, however much was typed.
      replace: true,
      resetScroll: false,
      state: { channelFilterWrite: write },
    });
  };

  return [box.text, change];
}
