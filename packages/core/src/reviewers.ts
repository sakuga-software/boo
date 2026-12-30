import {
  BOT_LOGIN,
  isThreadReply,
  parseDelay,
  reviewVerdict,
  type Comment,
  type Decision,
  type Review,
  type Verdict,
} from './decide.js';
import { findingsOf, summarizeFindings, type FindingsSummary } from './findings.js';
import {
  botThreads,
  ownerPathsOf,
  policyMisses,
  type MergePolicy,
  type OpenThread,
  type PolicyMiss,
} from './policy.js';

export type CheckState = 'pending' | 'success' | 'failure' | 'skipped';

export interface Check {
  name: string;
  state: CheckState;
  description?: string;
  /** The GitHub Actions workflow of the check, and the ID of its run. */
  workflow?: string;
  run?: number;
  /** The run of the check stopped before its end, for example because of a concurrency rule. */
  cancelled?: boolean;
  /** The check stands for a whole workflow run that does not run its jobs yet: queued, or waiting. */
  wholeRun?: boolean;
  /** The pending check did not start: it waits for a runner, an approval or another job. */
  queued?: boolean;
  /** The ID of the check run. For GitHub Actions, it is also the ID of the job. */
  id?: number;
  /** The first error line of the log of a failed reviewer check, if the tool read it. */
  error?: string;
  /** When the check run started and ended. A commit status has no time. */
  startedAt?: string;
  completedAt?: string;
  /** The page of the check: the log of the job for GitHub Actions. */
  url?: string;
}

/** What a check says about the pull request, after the rules of `summarizeChecks`. */
export type JobState =
  | 'passed'
  | 'failing'
  | 'running'
  | 'waiting'
  | 'skipped'
  | 'quota'
  | 'reviewer error'
  | 'cancelled';

export interface Job {
  state: JobState;
  check: Check;
}

export type ReviewerStatus =
  | Verdict
  | 'reviewing'
  | 'quota'
  | 'to retry'
  | 'requested'
  | 'stale'
  | 'skipped'
  | 'paused';

export interface Reviewer {
  login: string;
  name: string;
  bot: boolean;
  status: ReviewerStatus;
  /** The verdict that stands, with the rule of GitHub, over all the commits. */
  verdict?: Verdict;
  /** The real reviews: no thread reply and no quota refusal. */
  reviews: number;
  lastReviewAt?: Date;
  /** The time when the quota of the reviewer comes back, if a notice gives it. */
  until?: Date;
  /** The time of the quota refusal that gives the "quota" status. */
  refusedAt?: Date;
  progress?: { done: number; total: number };
  /** The reviewer is a PR-Agent install. Its review is a comment, so its status never counts as a GitHub verdict. */
  prAgent?: true;
}

export interface PullRequestFacts {
  head: string;
  author: string;
  mergeState: string;
  reviews: Review[];
  comments: Comment[];
  checks: Check[];
  /** The checks of the last commit of the base branch. */
  baseChecks?: Check[];
  requested: string[];
  now: Date;
  /** The CodeRabbit decision. It knows the quota clock of CodeRabbit better than a generic rule. */
  coderabbit?: Decision;
  /** The logins of the agents of the settings: a reply of an agent answers a finding. */
  agents?: readonly string[] | undefined;
  /** The names of the checks that a review bot runs: see `reviewerChecks` in the settings. */
  reviewerChecks?: readonly string[] | undefined;
  /** The facts that only the merge policy reads. */
  body?: string;
  openThreads?: OpenThread[];
  files?: string[];
  changes?: { files: number };
  /** How many review threads are not resolved. Undefined if the read did not count them. */
  unresolvedThreads?: number;
  /** The `reviewDecision` of GitHub in lower case. */
  reviewDecision?: string;
  /** A ruleset of the base branch needs the threads resolved. */
  threadsRequired?: boolean;
  policy?: MergePolicy | undefined;
  /** The login of the user of boo. */
  viewer?: string | undefined;
}

// The same words as the pr-signals.sh script of the review skills. They name no bot, so a new reviewer needs no edit.
const QUOTA = /quota|rate.limit|limit reached|unable to review|usage limit/i;
// Greptile writes "Confidence Score: 4/5", and Sakuga Review writes "Score de confiance : 4/5".
const CONFIDENCE = /(?:confidence score|score de confiance)\W{0,6}(\d{1,2})\s*\/\s*(\d{1,2})/i;
// Some reviewers show their progress in their review body, for example "Review progress `███░░` 2/3 files".
const PROGRESS = /(\d+)\s*\/\s*(\d+)\s+files/;

export const isBotLogin = (login: string) => login.endsWith('[bot]') || login === 'Copilot';
export const displayName = (login: string) =>
  login.replace(/\[bot\]$/, '').replace(/-(apps|bot|pull-request-reviewer)$/, '');
const time = (iso: string) => Date.parse(iso);
// A refusal and a progress bar sit in the first paragraph of a body. A review can quote both words further down.
const firstParagraph = (body = '') => body.trimStart().split(/\n\s*\n/)[0]!;
// A review that gives a confidence score reviewed the code, even if its summary says "quota": a
// change of the storage quota of an app is a subject of review, not a refusal of the reviewer.
const isRefusal = (body = '') => QUOTA.test(firstParagraph(body)) && !CONFIDENCE.test(body);
// A progress bar counts only on the first line of a body, where a bot shows it. A later one is a quote, a list or an example.
const progressIn = (body: string) => {
  const first = body.trimStart().split('\n')[0]!;
  return /^(```|~~~|>|[-*+]\s)/.test(first) ? null : PROGRESS.exec(first);
};
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/\[bot\]$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * Tells if a check belongs to a reviewer. No API links a check to a login, so the rule compares names:
 * - "claude-review" belongs to "sakuga-claude-review[bot]": the login ends with the check name;
 * - "Greptile Review" belongs to "greptile-apps[bot]": the same name without "review" and "apps";
 * - "CodeRabbit" belongs to "coderabbitai[bot]".
 * A check with one word matches only the whole name, so "test" does not belong to "test-review[bot]".
 */
export function checkBelongsTo(check: string, login: string): boolean {
  const name = slug(check);
  const owner = slug(login).replace(/(-(apps?|bot))+$/, '');
  const core = name.replace(/-reviews?$|-reviewer$/, '');
  return (
    name === owner ||
    (name.includes('-') && owner.endsWith(`-${name}`)) ||
    (core !== name && core === owner) ||
    owner === `${name}ai`
  );
}

function quotaUntil(refusal: Review, comments: Comment[]): Date | undefined {
  const notices = [
    { at: time(refusal.submitted_at), body: refusal.body ?? '' },
    ...comments
      .filter((comment) => comment.user?.login === refusal.user?.login && isRefusal(comment.body))
      .map((comment) => ({ at: time(comment.updated_at), body: comment.body })),
  ].toSorted((a, b) => a.at - b.at);
  for (const notice of notices.toReversed()) {
    const delay = parseDelay(notice.body);
    if (delay !== null) return new Date(notice.at + delay);
  }
  return undefined;
}

// Only the newest progress counts. A review with no progress after it ends the progress. A thread reply does not.
function progressOf(login: string, reviews: Review[], comments: Comment[]) {
  const bodies = [
    ...reviews
      .filter((review) => review.user?.login === login && !isThreadReply(review))
      .map((review) => ({ at: time(review.submitted_at), body: review.body ?? '', review: true })),
    ...comments
      .filter((comment) => comment.user?.login === login)
      .map((comment) => ({ at: time(comment.updated_at), body: comment.body, review: false })),
  ].toSorted((a, b) => a.at - b.at);
  const last = bodies.findLast(({ body, review }) => review || progressIn(body) !== null);
  const match = last && progressIn(last.body);
  return match ? { done: Number(match[1]), total: Number(match[2]) } : undefined;
}

function genericReviewer(login: string, facts: PullRequestFacts): Reviewer {
  const own = facts.reviews
    .filter((review) => review.user?.login === login && !isThreadReply(review))
    .toSorted((a, b) => time(a.submitted_at) - time(b.submitted_at));
  const real = own.filter((review) => !isRefusal(review.body));
  const lastRefusal = own.findLast((review) => isRefusal(review.body));
  const last = real.at(-1);
  const base = {
    login,
    name: displayName(login),
    bot: isBotLogin(login),
    reviews: real.length,
    ...(real.length > 0 && { verdict: reviewVerdict(real) }),
    ...(last && { lastReviewAt: new Date(last.submitted_at) }),
  };

  const progress = progressOf(login, facts.reviews, facts.comments);
  const running = facts.checks.some((check) => check.state === 'pending' && checkBelongsTo(check.name, login));
  if (running || (progress && progress.done < progress.total)) {
    return { ...base, status: 'reviewing', ...(progress && progress.done < progress.total && { progress }) };
  }
  if (real.some((review) => review.commit_id === facts.head)) return { ...base, status: reviewVerdict(real) };
  if (lastRefusal && (!last || time(last.submitted_at) < time(lastRefusal.submitted_at))) {
    const until = quotaUntil(lastRefusal, facts.comments);
    return { ...base, status: 'quota', refusedAt: new Date(lastRefusal.submitted_at), ...(until && { until }) };
  }
  if (facts.requested.includes(login)) return { ...base, status: 'requested' };
  return { ...base, status: 'stale' };
}

// PR-Agent posts its review as one comment, and edits it at each new review. Only an edit adds the commit line.
// Another comment of the same bot can quote the marker, so the marker counts only as a full line at the top of the body.
const PR_AGENT_MARKER = /^<!-- pr-agent:review[\w:-]* -->$/;
const isPrAgentReview = (body: string) => {
  const top = body
    .trimStart()
    .split('\n', 6)
    .map((line) => line.trim());
  return top[0]!.startsWith('## PR Reviewer Guide') || top.some((line) => PR_AGENT_MARKER.test(line));
};
const PR_AGENT_COMMIT = /Review updated until commit \S*\/commit\/([0-9a-f]{40})/;
const PR_AGENT_ADVICE = /Merge recommendation<\/strong>:\s*([^<]+)/;
const isPrAgentCheck = (check: Check) => slug(check.name).includes('pr-agent');

const prAgentReviews = (facts: PullRequestFacts) =>
  facts.comments.filter((comment) => comment.user && isPrAgentReview(comment.body));

function prAgentVerdict(body: string): Verdict {
  const advice = PR_AGENT_ADVICE.exec(body)?.[1]?.trim().toLowerCase();
  if (advice === 'safe to merge') return 'approved';
  return advice === 'changes required' ? 'changes requested' : 'commented';
}

/**
 * Returns the status of a PR-Agent install from its review comment:
 * - a running PR-Agent check on the head commit means that it reviews now;
 * - an edited comment names the commit that it covers;
 * - a comment with no edit covers the head commit, unless the head commit has PR-Agent checks and none of them passed.
 * A draft that becomes ready has a skipped check and a passed check on the same commit.
 */
function prAgentReviewer(reviewer: Reviewer, comment: Comment, facts: PullRequestFacts): Reviewer {
  const { until, progress, ...rest } = reviewer;
  const checks = facts.checks.filter(isPrAgentCheck);
  const commit = PR_AGENT_COMMIT.exec(comment.body)?.[1];
  const onHead = commit
    ? commit === facts.head
    : checks.length === 0 || checks.some((check) => check.state === 'success');
  const at = new Date(comment.updated_at);
  const reviewed = onHead ? prAgentVerdict(comment.body) : 'stale';
  return {
    ...rest,
    prAgent: true,
    status: checks.some((check) => check.state === 'pending') ? 'reviewing' : reviewed,
    reviews: reviewer.reviews + 1,
    lastReviewAt: reviewer.lastReviewAt && reviewer.lastReviewAt > at ? reviewer.lastReviewAt : at,
  };
}

function coderabbitStatus(decision: Decision, reviewer: Reviewer): Pick<Reviewer, 'status' | 'until'> {
  switch (decision.kind) {
    case 'reviewed':
      return { status: decision.verdict };
    case 'busy':
      return { status: 'reviewing' };
    case 'wait':
      return { status: 'quota', until: decision.availableAt };
    case 'trigger':
      return { status: 'to retry' };
    case 'pending':
      return { status: 'requested' };
    case 'skipped':
      return { status: 'skipped' };
    case 'paused':
      return { status: 'paused' };
    default:
      return { status: reviewer.reviews > 0 ? 'stale' : 'requested' };
  }
}

/**
 * Returns one entry for each reviewer of the pull request, in the order of their names. A reviewer is
 * a person or a bot that submitted a review or that GitHub asks for one, CodeRabbit if it commented,
 * and PR-Agent if it posted its review comment.
 * The author of the pull request is not a reviewer: their reviews are replies in the threads.
 */
export function reviewersOf(facts: PullRequestFacts): Reviewer[] {
  const logins = new Set([
    ...facts.reviews.filter((review) => !isThreadReply(review) && review.user).map((review) => review.user!.login),
    ...facts.requested,
  ]);
  if (facts.coderabbit && facts.coderabbit.kind !== 'unseen') logins.add(BOT_LOGIN);
  const prAgent = new Map(prAgentReviews(facts).map((comment) => [comment.user!.login, comment]));
  for (const login of prAgent.keys()) logins.add(login);
  logins.delete(facts.author);

  return [...logins]
    .map((login) => {
      const reviewer = genericReviewer(login, facts);
      const review = prAgent.get(login);
      if (review) return prAgentReviewer(reviewer, review, facts);
      if (login !== BOT_LOGIN || !facts.coderabbit) return reviewer;
      const { until, ...rest } = reviewer;
      return { ...rest, ...coderabbitStatus(facts.coderabbit, reviewer) };
    })
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

export interface ChecksSummary {
  total: number;
  passed: number;
  skipped: number;
  /** The checks that did not end: the ones that run and the ones in `waiting`. */
  pending: number;
  /** The pending checks that did not start. */
  waiting: number;
  /** The checks that fail, also the ones in `failedOnBase`. A reviewer check is in `reviewerErrors`, not here. */
  failed: string[];
  /** The reviewer checks that fail: the review bot failed, not the change. */
  reviewerErrors: { check: string; error?: string }[];
  /** The failing checks that also fail on the last commit of the base branch. */
  failedOnBase: string[];
  /** The checks of a cancelled run that a newer run of the same workflow replaces. They do not fail. */
  cancelled: string[];
  /** The checks that report a quota refusal of a reviewer, and not a result on the code. */
  quota: number;
  /** Each check with its state, in the order of GitHub. */
  jobs: Job[];
}

/**
 * True if a run of the same workflow on the same commit has the same check, and that check passed or
 * still runs. A newer run that does not run its jobs yet replaces each check. A push and a change of base can start a workflow twice, and a concurrency rule cancels one run.
 */
function replacedByNewerRun(check: Check, checks: readonly Check[]): boolean {
  if (!check.cancelled || !check.workflow) return false;
  return checks.some(
    (other) =>
      other.workflow === check.workflow &&
      other.run !== check.run &&
      (other.name === check.name || other.wholeRun) &&
      (other.state === 'success' || other.state === 'pending'),
  );
}

const failsOn = (name: string, checks: readonly Check[]) =>
  checks.some((check) => check.name === name && check.state === 'failure' && !check.cancelled);

/**
 * Sorts the checks of the head commit. A check is a quota check in these cases:
 * - its description names a quota;
 * - it fails and belongs to a reviewer that refused for quota.
 * A red check of a refused reviewer tells nothing about the code.
 */
export function summarizeChecks(
  checks: Check[],
  reviewers: Reviewer[],
  baseChecks: readonly Check[] = [],
  reviewerChecks: readonly string[] = [],
): ChecksSummary {
  const ofReviewer = (name: string) => reviewerChecks.some((other) => other.toLowerCase() === name.toLowerCase());
  const refused = reviewers.filter((reviewer) => reviewer.status === 'quota' || reviewer.status === 'to retry');
  const summary: ChecksSummary = {
    total: checks.length,
    passed: 0,
    skipped: 0,
    pending: 0,
    waiting: 0,
    failed: [],
    reviewerErrors: [],
    failedOnBase: [],
    cancelled: [],
    quota: 0,
    jobs: [],
  };
  const stateOf = (check: Check): JobState => {
    if (
      QUOTA.test(check.description ?? '') ||
      (check.state === 'failure' && refused.some((reviewer) => checkBelongsTo(check.name, reviewer.login)))
    )
      return 'quota';
    if (check.state === 'success') return 'passed';
    if (check.state === 'skipped') return 'skipped';
    if (check.state === 'pending') return check.queued || check.wholeRun ? 'waiting' : 'running';
    if (replacedByNewerRun(check, checks)) return 'cancelled';
    return ofReviewer(check.name) ? 'reviewer error' : 'failing';
  };
  for (const check of checks) {
    const state = stateOf(check);
    summary.jobs.push({ state, check });
    if (state === 'quota') summary.quota++;
    else if (state === 'passed') summary.passed++;
    else if (state === 'skipped') summary.skipped++;
    else if (state === 'running') summary.pending++;
    else if (state === 'waiting') {
      summary.pending++;
      summary.waiting++;
    } else if (state === 'cancelled') summary.cancelled.push(check.name);
    else if (state === 'reviewer error')
      summary.reviewerErrors.push({ check: check.name, ...(check.error && { error: check.error }) });
    else {
      summary.failed.push(check.name);
      if (failsOn(check.name, baseChecks)) summary.failedOnBase.push(check.name);
    }
  }
  return summary;
}

export type Overall =
  | 'conflicts'
  | 'changes requested'
  | 'checks failing'
  | 'reviewer error'
  | 'ready'
  | 'approved'
  | 'reviewing'
  | 'reviewed'
  | 'quota'
  | 'awaiting review';

const ON_HEAD: readonly ReviewerStatus[] = ['approved', 'changes requested', 'commented'];
/** True if the last review of the reviewer covers the head commit. */
export const isOnHead = (reviewer: Reviewer) => ON_HEAD.includes(reviewer.status);
// GitHub mergeable states that let an approved pull request merge. "unstable" means that a check fails,
// and summarizeChecks already decides if that check counts.
const MERGEABLE = new Set(['clean', 'has_hooks', 'unstable']);

/** Why GitHub refuses the merge: a review of a person, unresolved threads, a base branch that moved, or an unknown rule. */
export type ActionReason = 'review' | 'threads' | 'behind' | 'blocked';

/** A thing that a person must do before GitHub merges the pull request. The note has no text of a person. */
export interface RequiredAction {
  reason: ActionReason;
  note: string;
}

/**
 * The actions that GitHub needs before a merge. Each one comes from a fact of the read, and only if
 * the merge state is `blocked` or `behind`. A pull request that waits for its checks or its reviewers
 * has no action. The unresolved threads are an action only if a ruleset needs them resolved. Else they
 * are only a possible cause of a block that GitHub does not explain.
 */
export function requiredActions(
  facts: Pick<PullRequestFacts, 'mergeState' | 'reviewDecision' | 'unresolvedThreads' | 'threadsRequired'>,
  { overall, pending }: { overall: Overall; pending: number },
): RequiredAction[] {
  if (facts.mergeState === 'behind') return [{ reason: 'behind', note: 'behind the base branch: update it' }];
  if (facts.mergeState !== 'blocked') return [];
  const actions: RequiredAction[] = [];
  if (facts.reviewDecision === 'review_required')
    actions.push({ reason: 'review', note: 'GitHub requires an approving review' });
  const threads = facts.unresolvedThreads ?? 0;
  const unresolved = `${threads} unresolved thread${threads === 1 ? '' : 's'}`;
  if (threads > 0 && facts.threadsRequired) actions.push({ reason: 'threads', note: unresolved });
  if (actions.length === 0 && overall === 'approved' && pending === 0)
    actions.push({
      reason: 'blocked',
      note:
        threads > 0
          ? `a rule of the branch blocks the merge, maybe the ${unresolved}`
          : 'a rule of the branch blocks the merge',
    });
  return actions;
}

export interface Summary {
  reviewers: Reviewer[];
  checks: ChecksSummary;
  overall: Overall;
  /** The reviewers whose last review covers the head commit. */
  onHead: number;
  reviews: number;
  lastReview?: { name: string; at: Date };
  /** The rules of the merge policy that the pull request misses. */
  policy: PolicyMiss[];
  /** The findings of the review bots, and their answers. */
  findings: FindingsSummary;
  /** The unresolved bot threads, with no answer and answered. Undefined if the read did not read the threads. */
  threads?: { open: number; answered: number };
  /** The owner that the changed files need, and these files. Undefined if no file of the pull request is owned. */
  needsOwner?: { owner: string; paths: string[]; partial: boolean };
  /** Green, approved, mergeable, and every rule passes but `ownerOnly`: only the owner can merge it now. */
  readyForOwner: boolean;
  /** The actions that GitHub needs before a merge. */
  actions: RequiredAction[];
}

/**
 * Sums up a pull request. The approval follows the rule of GitHub over the standing verdict of each
 * reviewer: one request for changes wins over all the approvals.
 */
export function summarize(facts: PullRequestFacts): Summary {
  const reviewers = reviewersOf(facts);
  const checks = summarizeChecks(facts.checks, reviewers, facts.baseChecks, facts.reviewerChecks);
  const changes = reviewers.some((reviewer) => reviewer.verdict === 'changes requested');
  const approved = !changes && reviewers.some((reviewer) => reviewer.verdict === 'approved');
  const any = (...statuses: ReviewerStatus[]) => reviewers.some((reviewer) => statuses.includes(reviewer.status));

  const overallOf = (): Overall => {
    if (facts.mergeState === 'dirty') return 'conflicts';
    if (changes) return 'changes requested';
    if (checks.failed.length > 0) return 'checks failing';
    if (checks.reviewerErrors.length > 0) return 'reviewer error';
    if (approved && checks.pending === 0 && MERGEABLE.has(facts.mergeState)) return 'ready';
    if (approved) return 'approved';
    if (any('reviewing')) return 'reviewing';
    if (any(...ON_HEAD)) return 'reviewed';
    if (any('quota', 'to retry')) return 'quota';
    return 'awaiting review';
  };
  const findings = findingsOf({
    author: facts.author,
    body: facts.body ?? '',
    reviews: facts.reviews,
    comments: facts.comments,
    openThreads: facts.openThreads,
    agents: facts.agents,
  });
  const policy = policyMisses(facts.policy, {
    head: facts.head,
    body: facts.body ?? '',
    reviews: facts.reviews,
    comments: facts.comments,
    openThreads: facts.openThreads ?? [],
    files: facts.files,
    changedFiles: facts.changes?.files,
    viewer: facts.viewer,
    author: facts.author,
    agents: facts.agents,
    threadsRead: facts.openThreads !== undefined,
    findings,
  });
  // A rule of the team keeps the pull request from "ready to merge", as a rule of GitHub does.
  const plain = overallOf();
  const overall = plain === 'ready' && policy.length > 0 ? 'approved' : plain;
  const needsOwner = ownerPathsOf(facts.policy, { files: facts.files, changedFiles: facts.changes?.files });
  // For the owner, `ownerOnly` misses nothing: the pull request is then "ready to merge", and still waits for that owner.
  const readyForOwner = plain === 'ready' && Boolean(needsOwner) && policy.every((miss) => miss.rule === 'ownerOnly');

  const last = reviewers
    .filter((reviewer) => reviewer.lastReviewAt)
    .toSorted((a, b) => a.lastReviewAt!.getTime() - b.lastReviewAt!.getTime())
    .at(-1);
  return {
    reviewers,
    checks,
    overall,
    onHead: reviewers.filter(isOnHead).length,
    reviews: reviewers.reduce((total, reviewer) => total + reviewer.reviews, 0),
    ...(last && { lastReview: { name: last.name, at: last.lastReviewAt! } }),
    policy,
    findings: summarizeFindings(findings, facts.openThreads !== undefined),
    ...(facts.openThreads && {
      threads: botThreads(facts.policy?.resolvedBotThreads, {
        openThreads: facts.openThreads,
        author: facts.author,
        agents: facts.agents,
      }),
    }),
    ...(needsOwner && { needsOwner }),
    readyForOwner,
    actions: requiredActions(facts, { overall: plain, pending: checks.pending }),
  };
}

export interface Confidence {
  score: number;
  total: number;
}

/** Reads the confidence score that each reviewer gives in its last review or comment that has one. */
export function confidenceOf(reviews: readonly Review[], comments: readonly Comment[]): Map<string, Confidence> {
  const posts = [
    ...reviews.map((review) => ({ login: review.user?.login, body: review.body ?? '', at: review.submitted_at })),
    ...comments.map((comment) => ({ login: comment.user?.login, body: comment.body, at: comment.updated_at })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const scores = new Map<string, Confidence>();
  for (const { login, body } of posts) {
    const match = login ? CONFIDENCE.exec(body) : null;
    if (!login || !match) continue;
    const score = Number(match[1]);
    const total = Number(match[2]);
    if (total > 0 && score <= total) scores.set(login, { score, total });
  }
  return scores;
}
