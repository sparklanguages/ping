// Whether the Thread view opens as the side panel or expanded into a modal, kept in this
// browser like the panel's width (screens.md › Thread view). A new browser starts with
// the side panel. Storage can be missing or blocked; the page works without it.
import { readStored, writeStored } from '#/lib/storage';

export type ThreadViewMode = 'panel' | 'modal';

export const THREAD_VIEW_MODE_KEY = 'ping-thread-view-mode';

/** The kept mode, or the side panel when there's none or it can't be read. */
export function readThreadViewMode(): ThreadViewMode {
  return readStored(THREAD_VIEW_MODE_KEY) === 'modal' ? 'modal' : 'panel';
}

export function saveThreadViewMode(mode: ThreadViewMode) {
  writeStored(THREAD_VIEW_MODE_KEY, mode);
}
