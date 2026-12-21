// Whether the window is laptop size (768px and up, DESIGN.md › Layout), for layout that
// CSS alone can't switch, such as rendering a modal or not. Read with
// useSyncExternalStore, so it needs no effect and follows a resize.
import { useSyncExternalStore } from 'react';

const LAPTOP_QUERY = '(min-width: 768px)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia(LAPTOP_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function useLaptop(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(LAPTOP_QUERY).matches);
}
