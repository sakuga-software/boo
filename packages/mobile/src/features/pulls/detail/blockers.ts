import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { displayName } from '@sakuga-software/boo-core/reviewers';
import type { Tone } from '@sakuga-software/boo-core/theme';
import type { IconName } from '@/ui/icons';
import { formatTime } from '@/ui/time';
import { actionsOf, failedChecks } from '../list/triage';
import { askStateOf, namesOf, rerunnable, stillRuns, WHY_GITHUB } from '../state/actions';
import type { Powers } from '../state/use-pull-actions';

/** A place on GitHub. */
export type Place = 'checks' | 'pull' | 'files';

/** What an action of the details does: it opens a place on GitHub, or the relay does it. */
export type Target = Place | { kind: 'rerun' } | { kind: 'ask'; reviewer: string };

export const isGitHub = (target: Target): target is Place => typeof target === 'string';

/** A thing that keeps the pull request from a merge, and the action that can end it. */
export interface Blocker {
  icon: IconName;
  /** The tone of the icon. `claude` is the color of the mark of Claude. */
  tone: Tone | 'claude';
  what: string;
  why: string;
  action?: { label: string; icon: IconName; target: Target };
}

const ACTION_WHY: Record<PullRequestReport['actions'][number]['reason'], string> = {
  review: 'GitHub needs the approval of a person',
  threads: 'GitHub needs them resolved before a merge',
  behind: 'GitHub needs the branch up to date with its base',
  blocked: 'GitHub refuses the merge, and does not say why',
};

/** The failed checks: one line for the jobs that run again together, and one for each other check. */
function checkBlockers(report: PullRequestReport, power: Powers['rerun']): Blocker[] {
  const look = { label: 'Open', icon: 'external', target: 'checks' } as const;
  const failed = { icon: 'x', tone: 'red' } as const;
  const failing = failedChecks(report.checks);
  const again = rerunnable(report).map(({ name }) => name);
  const jobs = failing.filter((name) => again.includes(name));
  const out: Blocker[] = [];
  if (jobs.length > 0) {
    const what = jobs.length === 1 ? `${jobs[0]} fails` : `${jobs.length} jobs fail`;
    let why = jobs.length === 1 ? 'A check of the head commit is red' : jobs.join(', ');
    let action: Blocker['action'] = { label: 'Re-run', icon: 'retry', target: { kind: 'rerun' } };
    if (power === 'relay' || power === 'permission') {
      why = WHY_GITHUB[power];
      action = look;
    } else if (stillRuns(report)) {
      why = 'It can run again after the other jobs end';
      action = look;
    }
    out.push({ ...failed, what, why, action });
  }
  for (const name of failing.filter((name) => !again.includes(name)))
    out.push({ ...failed, what: `${name} fails`, why: 'A check of the head commit is red', action: look });
  for (const { check, error } of report.checks.reviewerErrors) {
    const can = again.includes(check) && (power === 'yes' || power === 'unknown') && !stillRuns(report);
    out.push({
      icon: 'warn',
      tone: 'yellow',
      what: `${check}: the review bot failed`,
      why: error ?? 'The bot failed, not the change',
      action: can ? { label: 'Re-run', icon: 'retry', target: { kind: 'rerun' } } : look,
    });
  }
  return out;
}

const ON_OLD_COMMIT = new Set(['stale', 'to retry', 'skipped', 'paused', 'quota', 'requested', 'reviewing']);

/** The reviews that ask for changes. One on an older commit still blocks: a new pass of its reviewer can lift it. */
function reviewBlockers(report: PullRequestReport, power: Powers['ask']): Blocker[] {
  return report.reviewers.flatMap((reviewer): Blocker[] => {
    const old = reviewer.verdict === 'changes requested' && ON_OLD_COMMIT.has(reviewer.mark);
    if (reviewer.mark !== 'changes requested' && !old) return [];
    const can = askStateOf(reviewer)?.can === true && power !== 'permission';
    let why = 'Answer the review, then ask again';
    const reads = reviewer.mark === 'requested' || reviewer.mark === 'reviewing';
    if (old) why = reads ? 'It reads the new commit' : 'On an older commit: a new review can lift it';
    if (old && reviewer.mark === 'quota') why = 'On an older commit, and it is out of quota';
    const open = reads ? undefined : ({ label: 'Open', icon: 'external', target: 'pull' } as const);
    const ask = { label: 'Ask again', icon: 'retry', target: { kind: 'ask', reviewer: reviewer.login } } as const;
    const action = can ? ask : open;
    return [
      {
        icon: 'pencil',
        tone: 'red',
        what: `${displayName(reviewer.login)} requested changes`,
        why,
        ...(action && { action }),
      },
    ];
  });
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * What keeps the pull request from a merge, the most urgent first: the failing checks, the reviews that
 * ask for changes, the conflicts, the agent that stopped, then the rules of the merge policy. A pull
 * request that is ready to merge has none.
 */
export function blockersOf(
  report: PullRequestReport,
  reports: readonly PullRequestReport[],
  powers: Powers = { rerun: 'unknown', ask: 'unknown' },
): Blocker[] {
  if (report.state === 'merged' || report.state === 'closed') return [];
  const out: Blocker[] = [];
  const open = { label: 'Open', icon: 'external', target: 'pull' } as const;
  if (report.error) out.push({ icon: 'x', tone: 'red', what: 'The relay could not read it', why: report.error });
  out.push(...checkBlockers(report, powers.rerun), ...reviewBlockers(report, powers.ask));
  if (report.state === 'conflicts') {
    const restack = report.stack.restack;
    out.push({
      icon: 'warn',
      tone: 'red',
      what: `Conflicts with ${report.base ?? 'the base branch'}`,
      why: restack ? `Its parent on ${restack.oldBase} merged: rebase it` : 'Rebase it, or merge the base branch',
      action: open,
    });
  }
  const sub = report.agent.subAgent;
  if (sub?.state === 'failed' || sub?.state === 'stopped')
    out.push({
      icon: 'claude',
      tone: 'claude',
      what: 'No agent works on it',
      why: `The sub-agent ${sub.state}${sub.error ? `: ${sub.error}` : ''}`,
    });
  else if (report.stalled)
    out.push({ icon: 'zz', tone: 'yellow', what: 'Stalled', why: 'It needs work, and no commit came for a while' });
  for (const { reason, note } of actionsOf(report))
    out.push({
      icon: 'flag',
      tone: 'yellow',
      what: capital(note),
      why: ACTION_WHY[reason],
      action: reason === 'threads' ? { label: 'Open', icon: 'external', target: 'files' } : open,
    });
  for (const { note } of report.policy)
    out.push({ icon: 'gauge', tone: 'yellow', what: capital(note), why: 'A rule of the merge policy', action: open });
  if (report.threads && report.threads.open > 0) {
    const open = report.threads.open;
    out.push({
      icon: 'dot',
      tone: 'cyan',
      what: `${open} bot thread${open === 1 ? '' : 's'} with no answer`,
      why: 'Answer them on GitHub',
      action: { label: 'Open', icon: 'external', target: 'files' },
    });
  }
  const parent = report.stack.parent;
  if (parent) {
    const state = reports.find((other) => `${other.repo}#${other.number}` === parent)?.state;
    if (state !== 'merged')
      out.push({
        icon: 'stack',
        tone: 'magenta',
        what: `Stacked on #${parent.slice(parent.lastIndexOf('#') + 1)}`,
        why: state ? `Merge it first: it is ${state}` : 'Merge it first',
      });
  }
  if (report.needsOwner)
    out.push({
      icon: 'people',
      tone: 'yellow',
      what: `Needs ${report.needsOwner.owner}`,
      why: `${report.needsOwner.paths.length} file${report.needsOwner.paths.length === 1 ? '' : 's'} need their review`,
    });
  if (report.state === 'quota' && report.notes.coderabbit?.kind === 'wait')
    out.push({
      icon: 'quota',
      tone: 'yellow',
      what: 'A reviewer is out of quota',
      why: `It reviews again at ${formatTime(new Date(report.notes.coderabbit.availableAt))}`,
    });
  return out;
}

/** The address on GitHub of a target. For an action of the relay, the place where the person can do it. */
export function targetUrl(report: Pick<PullRequestReport, 'url'>, target: Target): string {
  let place: Place = 'pull';
  if (isGitHub(target)) place = target;
  else if (target.kind === 'rerun') place = 'checks';
  return place === 'pull' ? report.url : `${report.url}/${place}`;
}

/** The main button of the action bar. */
export interface MainAction {
  label: string;
  icon?: IconName;
  do: Target | 'merge' | 'read';
}

/**
 * The next thing that the person can do, in this order:
 * 1. the merge, if it is ready;
 * 2. the action of the first blocker, with its object;
 * 3. a new pass of a reviewer that read an older commit, if nothing fails;
 * 4. the read of the change, while the pull request waits for others.
 */
export function mainAction(
  report: PullRequestReport,
  blockers: readonly Blocker[],
  powers: Powers = { rerun: 'unknown', ask: 'unknown' },
): MainAction {
  if (report.state === 'merged' || report.state === 'closed')
    return { label: 'View on GitHub', icon: 'external', do: 'pull' };
  if (report.state === 'ready to merge') return { label: 'Merge', do: 'merge' };
  const first = blockers.find((blocker) => blocker.action)?.action;
  if (first) {
    const { target, icon } = first;
    if (isGitHub(target))
      return { label: target === 'checks' ? 'See the checks on GitHub' : 'Open on GitHub', icon, do: target };
    if (target.kind === 'rerun')
      return { label: `Re-run ${namesOf(rerunnable(report).map(({ name }) => name))}`, icon, do: target };
    return { label: `Ask ${displayName(target.reviewer)} again`, icon, do: target };
  }
  if (report.error) return { label: 'Open on GitHub', icon: 'external', do: 'pull' };
  const late =
    powers.ask !== 'permission' && report.reviewers.find((reviewer) => askStateOf(reviewer)?.can && !reviewer.onHead);
  if (late && blockers.length === 0)
    return { label: `Ask ${displayName(late.login)} again`, icon: 'retry', do: { kind: 'ask', reviewer: late.login } };
  return { label: 'Read the change', icon: 'eye', do: 'read' };
}
