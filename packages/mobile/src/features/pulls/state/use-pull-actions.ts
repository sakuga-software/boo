import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { Linking } from 'react-native';
import { powerIn, rerunProgress, type Power } from './actions';
import { usePullsContext } from './pulls-context';
import { isGitHub, targetUrl, type Target } from '../detail/blockers';
import { useInstallations } from '@/features/relay/use-installations';

export interface Powers {
  rerun: Power;
  ask: Power;
}

/** The actions on one pull request: what the relay can do, what runs, and `act`, which opens GitHub if the relay cannot. */
export function usePullActions(report: PullRequestReport | undefined, now: Date, onFail: (url: string) => void) {
  const { actions } = usePullsContext();
  const installations = useInstallations();
  const powers: Powers = {
    rerun: powerIn(installations, report?.repo ?? '', 'canRerun'),
    ask: powerIn(installations, report?.repo ?? '', 'canAsk'),
  };
  const open = (target: Target) => {
    if (!report) return;
    const url = targetUrl(report, target);
    Linking.openURL(url).catch(() => onFail(url));
  };
  const act = async (target: Target) => {
    if (!report || isGitHub(target)) return open(target);
    const mustOpen =
      target.kind === 'rerun'
        ? await actions.start(report, 'rerun')
        : await actions.start(report, 'ask', target.reviewer);
    if (mustOpen) open(target);
  };
  const rerun = report && actions.rerunOf(report);
  return { powers, open, act, askOf: actions.askOf, rerun: rerun && rerunProgress(rerun, report, now) };
}
