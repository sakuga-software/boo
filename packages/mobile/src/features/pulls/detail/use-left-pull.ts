import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useCallback, useEffect, useState } from 'react';
import { hasLeft, leftPull, readLeft, type LeftPull, type LeftRead } from './merged';
import { useRelayContext } from '@/features/relay/relay-context';

/** The pull requests that the phone read: a second look shows all at once. */
const known = new Map<string, LeftRead>();

export interface LeftState {
  /** Undefined: the pull request is in the list, and open. */
  pull: LeftPull | undefined;
  status: 'loading' | 'ready' | 'failed';
  message?: string;
  retry: () => void;
}

/** A pull request that is merged, closed, or out of the list. `loaded`: the list of the relay is here. */
export function useLeftPull(
  repo: string,
  number: number,
  listed: PullRequestReport | undefined,
  loaded: boolean,
  /** The time of the merge that the route gives. The list knows it better. */
  routeMergedAt?: string,
): LeftState {
  const relay = useRelayContext();
  const connection = relay.state.status === 'signedIn' ? relay.state.connection : undefined;
  const { recheck } = relay;
  const key = `${connection?.url} ${connection?.login} ${repo}#${number}`;
  const mergedAt = listed ? (listed.mergedAt ?? undefined) : routeMergedAt;
  const isLeft = listed ? hasLeft(listed) : loaded || mergedAt !== undefined;
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ key: string; read: LeftRead }>();
  const [open, setOpen] = useState<{ key: string; report: PullRequestReport }>();
  if (listed && !hasLeft(listed) && open?.report !== listed) setOpen({ key, report: listed });

  useEffect(() => {
    if (!connection || !isLeft) return;
    let current = true;
    void readLeft(connection, fetch, { repo, number, ...(mergedAt && { mergedAt }) }, new Date()).then((read) => {
      if (read.status === 'ok' && (read.read || read.day)) known.set(key, read);
      if (!current) return;
      if (read.status === 'expired') return void recheck(connection);
      setAnswer({ key, read });
    });
    return () => {
      current = false;
    };
  }, [connection, isLeft, repo, number, mergedAt, key, recheck, attempt]);

  const retry = useCallback(() => {
    setAnswer(undefined);
    setAttempt((count) => count + 1);
  }, []);
  if (!isLeft) return { pull: undefined, status: 'ready', retry };
  const fresh = answer?.key === key ? answer.read : undefined;
  const read = fresh?.status === 'ok' ? fresh : (known.get(key) ?? fresh);
  const found = read?.status === 'ok' ? read : undefined;
  const pull = leftPull({
    repo,
    number,
    ...(mergedAt && { mergedAt }),
    ...(listed && { listed }),
    ...(open?.key === key && { before: open.report }),
    ...(found?.read && { read: found.read }),
    ...(found?.day && { day: found.day }),
  });
  if (!read) return { pull, status: 'loading', retry };
  return read.status === 'failed'
    ? { pull, status: 'failed', message: read.message, retry }
    : { pull, status: 'ready', retry };
}
