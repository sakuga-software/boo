import type { RelayConnection } from '@sakuga-software/boo-core/relay';
import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useCallback, useRef, useState } from 'react';
import { reportKey } from '../view';
import { jobKey, postAction, rerunnable, type PullAction } from './actions';

/** The relay reads GitHub about 2 seconds after an action. With no open stream, this read shows it. */
const READ_AFTER_MS = 5_000;

const keyOf = (report: PullRequestReport, kind: PullAction['kind'], reviewer = '') =>
  `${reportKey(report)} ${kind} ${reviewer}`;

/**
 * The actions that the person started on this phone, for one session. They stay while the app is open, so a
 * sheet that closes and opens again shows where they stand. `start` gives true if GitHub must do the action.
 */
export function useActions(
  connection: RelayConnection | undefined,
  fetchFn: typeof fetch,
  reread: () => void,
  onExpired: (connection: RelayConnection) => void,
) {
  const [entry, setEntry] = useState<{ session?: string; actions: Record<string, PullAction> }>({ actions: {} });
  const sending = useRef(new Set<string>());
  const session = connection?.session;
  const actions = entry.session === session ? entry.actions : {};

  const start = useCallback(
    async (report: PullRequestReport, kind: PullAction['kind'], reviewer?: string): Promise<boolean> => {
      const key = keyOf(report, kind, reviewer);
      if (!connection || !report.headSha || sending.current.has(key)) return false;
      sending.current.add(key);
      const save = (action: PullAction | undefined) =>
        setEntry((old) => {
          const kept = old.session === connection.session ? { ...old.actions } : {};
          if (action) kept[key] = action;
          else delete kept[key];
          return { session: connection.session, actions: kept };
        });
      const jobs = kind === 'rerun' ? rerunnable(report) : [];
      const action: PullAction = {
        kind,
        sha: report.headSha,
        at: Date.now(),
        before: Object.fromEntries(jobs.map((job) => [jobKey(job), job.startedAt])),
        ...(reviewer && { reviewer }),
      };
      save(action);
      const result = await postAction(connection, fetchFn, kind === 'rerun' ? '/rerun' : '/ask', {
        repo: report.repo,
        number: report.number,
        sha: report.headSha,
        ...(reviewer && { reviewer }),
      });
      sending.current.delete(key);
      if (result.status === 'expired') {
        save(undefined);
        onExpired(connection);
        return false;
      }
      const started = jobs.filter(({ name }) => result.status === 'done' && result.jobs.includes(name));
      const before =
        started.length > 0 ? Object.fromEntries(started.map((job) => [jobKey(job), job.startedAt])) : action.before;
      save({ ...action, before, result });
      if (result.status === 'done') setTimeout(reread, READ_AFTER_MS);
      return result.status === 'github';
    },
    [connection, fetchFn, onExpired, reread],
  );

  return {
    start,
    rerunOf: (report: PullRequestReport) => actions[keyOf(report, 'rerun')],
    askOf: (report: PullRequestReport, reviewer: string) => actions[keyOf(report, 'ask', reviewer)],
  };
}
