import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attentionOf } from './attention.js';

const at = '2026-12-31T10:00:00Z';
const review = (body: string, login = 'kento-review[bot]') => ({
  user: { login },
  commit_id: 'a',
  submitted_at: at,
  body,
});
const comment = (body: string) => ({ user: { login: 'bob' }, body, created_at: at, updated_at: at });
const marks = (body: string) => attentionOf({ reviews: [], comments: [], body }).map(({ kind, text }) => [kind, text]);

test('the critical areas of Kentō come once, and stay after a review with no mark', () => {
  const kento = '**Confidence score: 4/5** · Nothing blocking · Critical change (data migrations). Safe to merge.';
  assert.deepEqual(
    attentionOf({
      reviews: [review(kento), review(kento), review('**Confidence score: 5/5** · Nothing blocking.')],
      comments: [comment('Critical change (payments)')],
      body: 'Critical change (data migrations). The same summary.',
    }),
    [
      { kind: 'critical', text: 'data migrations', by: 'kento-review[bot]' },
      { kind: 'critical', text: 'payments', by: 'bob' },
    ],
  );
});

test('a review of a bot and a description can ask for a person, with a reason', () => {
  assert.deepEqual(
    attentionOf({
      reviews: [
        review(
          '**No issues found**\n\n<sub>**Requires human review**: Changes who can <b>sign in</b>.</sub>',
          'cubic-dev-ai[bot]',
        ),
      ],
      comments: [],
      body: '**CRITICAL** — this changes the stock ledger.\n\n## What',
    }),
    [
      { kind: 'human review', text: 'Changes who can sign in.', by: 'cubic-dev-ai[bot]' },
      { kind: 'critical', text: 'this changes the stock ledger.', by: null },
    ],
  );
  assert.deepEqual(marks('This one needs human review'), [['human review', null]]);
  assert.deepEqual(marks('This is not safe. It needs human review'), [['human review', null]]);
  assert.deepEqual(marks('A manual review is required.'), [['human review', null]]);
  assert.deepEqual(marks('Needs a human review\nNeeds human review: the prices'), [['human review', 'the prices']]);
});

test('a negation of another clause does not hide a mark', () => {
  for (const text of [
    'No issues, needs human review',
    'No issues found but needs human review',
    'Not tested and needs human review',
    'No migration needs human review',
    'It is not small, so it requires human review',
  ])
    assert.deepEqual(marks(text), [['human review', null]], text);
});

test('a sentence with the word critical, a negation or a quote in code is no mark', () => {
  for (const text of [
    'A critical change that the review did not verify (see above)',
    'The critical path is faster, and CRITICAL is a level',
    'It does not need human review',
    "It doesn't require human review",
    'No human review is needed',
    'It no longer needs human review',
    'It does not really need human review',
    'It does not seem to need a human review',
    'It does not seem to me that this small change would really need human review',
    'The mark `**CRITICAL**` and `needs human review`',
    '```\nCritical change (payments)\n```',
  ])
    assert.deepEqual(marks(text), [], text);
  assert.deepEqual(attentionOf({ reviews: [], comments: [] }), []);
});

test('a long reason stops at a word', () => {
  const [mark] = attentionOf({ reviews: [], comments: [], body: `**CRITICAL**: ${'word '.repeat(80)}` });
  assert.ok(mark!.text!.length <= 201 && mark!.text!.endsWith('word…'));
});

test('a text of the maximum size of GitHub does not stop the relay', () => {
  const start = performance.now();
  for (const text of ['word ', 'a', 'needs ', '**CRITICAL** ', '`', '<'])
    marks(text.repeat(Math.ceil(65_536 / text.length)));
  assert.ok(performance.now() - start < 1_000);
});
