import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useEffect, useState } from 'react';
import { readDay, shiftDate } from '../day/day';
import { phoneZone } from '../quiet/quiet';
import { useRelayContext } from '../relay/relay-context';
import { MERGED_DAYS, mergedReports, withMerges, type MergedItem } from './merged';

/** The block does not wait longer than this for the history. */
const WAIT_MS = 3_000;

const NONE: ReadonlyMap<string, MergedItem> = new Map();

/**
 * The merges of the last days, from the history of the relay (`GET /state/day`) and from the list. `today`
 * is the date on the phone. `ready`: the history is read, or it takes too long to wait for it. A day that the relay does not give changes nothing: the next read tries again.
 */
export function useMerged(
  reports: readonly PullRequestReport[],
  today: string,
): { merges: ReadonlyMap<string, MergedItem>; ready: boolean } {
  const relay = useRelayContext();
  const connection = relay.state.status === 'signedIn' ? relay.state.connection : undefined;
  const owner = connection && `${connection.url} ${connection.login}`;
  const [known, setKnown] = useState<{ owner?: string; merges: ReadonlyMap<string, MergedItem> }>({ merges: NONE });

  const [ready, setReady] = useState(false);

  // The merges of the list come at once, before the history has them.
  const merges = withMerges(known.owner === owner ? known.merges : NONE, mergedReports(reports));

  useEffect(() => {
    if (!connection) return;
    let current = true;
    const timer = setTimeout(() => setReady(true), WAIT_MS);
    void (async () => {
      for (let day = 0; day < MERGED_DAYS && current; day++) {
        const read = await readDay(connection, fetch, shiftDate(today, -day), phoneZone());
        if (!current) return;
        if (read.status !== 'ok') break;
        setKnown((before) => {
          const start = before.owner === owner ? before.merges : NONE;
          const next = withMerges(start, read.value.merged);
          return next === start && before.owner === owner ? before : { ...(owner && { owner }), merges: next };
        });
      }
      if (current) setReady(true);
    })();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [connection, owner, today]);

  // A merge of the list stays known after the relay takes it out of the list.
  if (known.owner !== owner || known.merges !== merges) setKnown({ ...(owner && { owner }), merges });
  return { merges, ready };
}
