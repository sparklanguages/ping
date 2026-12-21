import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readThreadViewMode, saveThreadViewMode, THREAD_VIEW_MODE_KEY } from './view-mode';

/** A Map-backed localStorage: the unit tests run in Node, which has none. */
function fakeStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}

describe('the Thread view mode kept in the browser', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', fakeStorage());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('starts as the side panel in a new browser', () => {
    expect(readThreadViewMode()).toBe('panel');
  });

  it('keeps Expand for the next Thread opened', () => {
    saveThreadViewMode('modal');
    expect(readThreadViewMode()).toBe('modal');
    saveThreadViewMode('panel');
    expect(readThreadViewMode()).toBe('panel');
  });

  it('falls back to the side panel for a kept value it can’t read', () => {
    localStorage.setItem(THREAD_VIEW_MODE_KEY, 'fullscreen');
    expect(readThreadViewMode()).toBe('panel');
  });

  it('falls back to the side panel when storage is blocked', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    saveThreadViewMode('modal');
    expect(readThreadViewMode()).toBe('panel');
  });
});
