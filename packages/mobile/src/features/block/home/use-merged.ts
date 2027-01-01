import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useEffect, useMemo, useState } from 'react';
import { readDay, shiftDate, type MergedPull } from '@/features/day/day';
import { phoneZone } from '@/features/quiet/quiet';
import { useRelayContext } from '@/features/relay/relay-context';
import { MERGED_DAYS, mergedReports, withMerges, withSaved, type MergedItem } from './merged';
import type { Item } from '../world/world';

/** The block does not wait longer than this for the history. */
const WAIT_MS = 3_000;
const RETRY_MS = 30_000;

const NONE: ReadonlyMap<string, MergedItem> = new Map();

/** What the phone read for one login: the merges of the history, and the ones that the list had. */
interface Read {
  owner: string | undefined;
  history: readonly MergedPull[];
  listed: ReadonlyMap<string, MergedItem>;
  complete: boolean;
}

/**
 * The merges of the last days: from the history of the relay (`GET /state/day`), from the list, and from the
 * block that the person left (`saved`). `today` is the date on the phone.
 *
 * - `complete`: the relay gave every day. Before that, a pull request that is not in the list can be a merge
 *   that the phone does not know, so its piece must stay.
 * - `ready`: the history is complete, or it takes too long to wait for it.
 */
export function useMerged(
  reports: readonly PullRequestReport[],
  today: string,
  saved: readonly Item[] | undefined,
): { merges: ReadonlyMap<string, MergedItem>; ready: boolean; complete: boolean } {
  const relay = useRelayContext();
  const connection = relay.state.status === 'signedIn' ? relay.state.connection : undefined;
  const owner = connection && `${connection.url} ${connection.login}`;
  const [read, setRead] = useState<Read>({ owner, history: [], listed: NONE, complete: false });
  const [late, setLate] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const mine = read.owner === owner ? read : undefined;

  // The relay takes a merge out of its list some minutes later: the phone keeps it.
  const listed = withMerges(mine?.listed ?? NONE, mergedReports(reports));
  if (!mine || mine.listed !== listed)
    setRead({ owner, history: mine?.history ?? [], listed, complete: mine?.complete ?? false });

  useEffect(() => {
    const timer = setTimeout(() => setLate(true), WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!connection) return;
    let current = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      const history: MergedPull[] = [];
      for (let day = 0; day < MERGED_DAYS; day++) {
        const answer = await readDay(connection, fetch, shiftDate(today, -day), phoneZone());
        if (!current) return;
        if (answer.status !== 'ok') {
          timer = setTimeout(() => setAttempt((count) => count + 1), RETRY_MS);
          return;
        }
        history.push(...answer.value.merged);
      }
      setRead((before) => ({ owner, history, listed: before.owner === owner ? before.listed : NONE, complete: true }));
    })();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [connection, owner, today, attempt]);

  const history = mine?.history;
  // The size that the block already shows comes first, so a piece never changes.
  const merges = useMemo(() => withMerges(withSaved(listed, saved ?? []), history ?? []), [listed, saved, history]);
  const complete = mine?.complete ?? false;
  return { merges, ready: complete || late, complete };
}
