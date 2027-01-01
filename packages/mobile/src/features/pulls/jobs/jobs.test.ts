import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JobState } from '@sakuga-software/boo-core/reviewers';
import { ciView, jobsOf, jobsTone, jobsWords, jobTime, type ReportJob } from './jobs';
import { report } from '../report-fixture';

const now = new Date('2026-12-31T12:00:00.000Z');

const job = (state: JobState, patch: Partial<ReportJob> = {}): ReportJob => ({
  name: state,
  workflow: 'CI',
  state,
  startedAt: '2026-12-31T11:50:00.000Z',
  completedAt: '2026-12-31T11:51:12.000Z',
  url: null,
  ...patch,
});

const withJobs = (number: number, ...states: JobState[]) =>
  report({ number, checks: { ...report().checks, jobs: states.map((state) => job(state)) } });

test('the jobs come with the most urgent state first, in the order of GitHub inside a state', () => {
  const jobs = [
    job('passed', { name: 'a' }),
    job('skipped'),
    job('failing'),
    job('passed', { name: 'b' }),
    job('running'),
  ];
  const sorted = jobsOf(report({ checks: { ...report().checks, jobs } }))!;
  assert.deepEqual(
    sorted.map(({ name }) => name),
    ['failing', 'running', 'a', 'b', 'skipped'],
  );
});

test('a relay older than the jobs gives no jobs, and no view of the CI', () => {
  const { jobs: _jobs, ...checks } = report().checks;
  const old = report({ checks: checks as ReturnType<typeof report>['checks'] });
  assert.equal(jobsOf(old), undefined);
  assert.equal(ciView([old]), undefined);
});

test('the words count the jobs that did not pass, or say that all of them passed', () => {
  assert.equal(
    jobsWords([job('failing'), job('running'), job('running'), job('waiting'), job('passed')]),
    '1 failing · 2 running · 1 waiting',
  );
  assert.equal(jobsWords([job('passed'), job('passed'), job('skipped')]), 'all 2 passed');
  assert.equal(jobsWords([job('skipped')]), undefined);
  assert.equal(jobsTone([job('waiting'), job('passed')]), 'yellow');
  assert.equal(jobsTone([job('passed')]), 'green');
});

test('a job that ended gives its duration, and a job that runs gives its time since the start', () => {
  assert.equal(jobTime(job('passed'), now), '1:12');
  assert.equal(jobTime(job('running', { completedAt: null }), now), 'for 10 min');
  assert.equal(jobTime(job('waiting', { completedAt: null }), now), undefined);
  assert.equal(jobTime(job('failing', { startedAt: null }), now), undefined);
  assert.equal(jobTime(job('running', { startedAt: 'soon' }), now), undefined);
  assert.equal(jobTime(job('failing', { completedAt: 'soon' }), now), undefined);
  assert.equal(jobTime(job('failing', { completedAt: '0001-01-01T00:00:00Z' }), now), undefined);
});

test('the CI puts the failing pull requests first, and leaves out the merged ones', () => {
  const merged = { ...withJobs(5, 'failing'), state: 'merged' };
  const ci = ciView([
    withJobs(1, 'passed'),
    withJobs(2, 'passed', 'waiting'),
    withJobs(3, 'running', 'failing'),
    withJobs(4, 'skipped'),
    merged,
  ])!;
  assert.deepEqual(
    ci.unfinished.map((row) => row.report.number),
    [3, 2],
  );
  assert.equal(ci.green, 1);
  assert.equal(ci.jobs.length, 6);
});
