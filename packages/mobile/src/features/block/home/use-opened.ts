import { usePathname } from 'expo-router';
import { useState } from 'react';
import { openedAt, type Opened } from './opened-at';

/** What is open over the block, from the route: a tap, a notification and a link all give the same. */
export function useOpened(): Opened {
  const path = usePathname();
  const [state, setState] = useState<Opened & { path: string }>(() => ({ ...openedAt(undefined, path), path }));
  if (state.path === path) return state;
  const next = { ...openedAt(state, path), path };
  setState(next);
  return next;
}
