import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { awayWords, type Visit } from './memory';
import type { Item } from '../world/world';

/** The words stay this long, and the changes have this long to come after a return. */
const WORDS_MS = 12_000;
const RETURN_MS = 60_000;

/**
 * The words of what changed while the person was away: after a start of the app (`saved`), and after a return
 * to it. `items` is undefined while the list is not complete.
 */
export function useAway(items: readonly Item[] | undefined, saved: Visit | undefined, now: Date): string | undefined {
  // The visit before this one, and the time of the return.
  const [visit, setVisit] = useState<{ left: Visit; back: Date }>();
  const [started, setStarted] = useState(false);
  if (!started && items) {
    setStarted(true);
    if (saved) setVisit({ left: saved, back: now });
  }

  useEffect(() => {
    if (!items) return;
    let left: Visit | undefined;
    const change = AppState.addEventListener('change', (state) => {
      if (state === 'background') left = { at: new Date().toISOString(), pieces: items };
      else if (state === 'active' && left) {
        setVisit({ left, back: new Date() });
        left = undefined;
      }
    });
    return () => change.remove();
  }, [items]);

  const words = useMemo(() => visit && items && awayWords(visit.left, items, visit.back), [visit, items]);
  const shows = words !== undefined;
  useEffect(() => {
    if (!visit) return;
    const timer = setTimeout(() => setVisit(undefined), shows ? WORDS_MS : RETURN_MS);
    return () => clearTimeout(timer);
  }, [visit, shows]);
  return words;
}
