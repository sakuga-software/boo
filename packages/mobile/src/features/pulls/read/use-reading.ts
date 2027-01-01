import type { PullReading } from '@sakuga-software/boo-core/reading';
import { useCallback, useEffect, useState } from 'react';
import { useRelayContext } from '@/features/relay/relay-context';
import { readPull } from './reading';

export type ReadingState =
  | { status: 'loading' }
  | { status: 'ready'; reading: PullReading }
  | { status: 'failed'; message: string };

/** The change of a pull request, read from the relay. A new `head` in the list reads it again. */
export function useReading(repo: string, number: string, head: string | null | undefined) {
  const relay = useRelayContext();
  const connection = relay.state.status === 'signedIn' ? relay.state.connection : undefined;
  const { recheck } = relay;
  const [attempt, setAttempt] = useState(0);
  const key = `${connection?.url} ${repo}#${number}`;
  const [read, setRead] = useState<{ key: string; value: ReadingState }>({ key: '', value: { status: 'loading' } });

  useEffect(() => {
    if (!connection) return;
    let current = true;
    void readPull(connection, fetch, repo, number).then((result) => {
      if (!current) return;
      if (result.status === 'expired') return void recheck(connection);
      setRead({ key, value: result.status === 'ok' ? { status: 'ready', reading: result.value } : result });
    });
    return () => {
      current = false;
    };
  }, [connection, repo, number, head, key, recheck, attempt]);

  const retry = useCallback(() => {
    setRead({ key: '', value: { status: 'loading' } });
    setAttempt((count) => count + 1);
  }, []);
  return { state: read.key === key ? read.value : ({ status: 'loading' } as const), retry };
}
