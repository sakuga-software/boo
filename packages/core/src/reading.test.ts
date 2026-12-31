import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blocksOf, mediaOf, reviewNote } from './reading.js';

test('the media are the recordings and the pictures, once each, and not the badges of the bots', () => {
  const video = 'https://files.example.com/public/pr12-20261230-203226-undo-an-upload.webm';
  const comment = `<video src="${video}" controls></video>\n\n([video](${video}) if the player does not show)`;
  assert.deepEqual(
    mediaOf([
      '<img src="https://review.example.com/badge/4.svg">',
      comment,
      'See https://files.example.com/a/dark_mode.PNG.',
    ]),
    [
      { kind: 'video', url: video, name: 'Undo an upload' },
      { kind: 'image', url: 'https://files.example.com/a/dark_mode.PNG', name: 'Dark mode' },
    ],
  );
});

test('an attachment of GitHub gets its kind from the text around it', () => {
  const at = 'https://github.com/user-attachments/assets/';
  assert.deepEqual(
    mediaOf([`<video controls src="${at}1">`, `![before](${at}2)`, `<img width="300" src="${at}3" />`, `${at}4`]).map(
      ({ kind }) => kind,
    ),
    ['video', 'image', 'image', 'file'],
  );
});

test('a link with http, another scheme or no media gives nothing', () => {
  assert.deepEqual(mediaOf(['http://a.test/x.png javascript:x.mp4 https://a.test/x https://a.test/x.constructor']), []);
});

test('a link around code keeps the code, and a link around a picture gives nothing', () => {
  assert.deepEqual(
    blocksOf('- [`ab12`](https://a.test/c) Fix `<b>`\n\n[![badge](https://a.test/b.svg)](https://a.test)'),
    [{ kind: 'item', text: 'ab12 Fix <b>', depth: 0 }],
  );
});

test('a description gives headings, texts, items and code, with no Markdown mark', () => {
  const body = [
    '## What changes',
    '',
    'The **filter** stays in the',
    'address: see [the page](https://a.test) and `a_b * c`.',
    '',
    '- First, with _one_ mark',
    '  - [x] Nested &amp; done',
    '1. Numbered',
    '',
    '```ts',
    'const a = **b;',
    '```',
    '| Who | Can |',
    '| --- | :-: |',
    '| Owner | `write` |',
  ].join('\r\n');
  assert.deepEqual(blocksOf(body), [
    { kind: 'heading', text: 'What changes' },
    { kind: 'text', text: 'The filter stays in the address: see the page and a_b * c.' },
    { kind: 'item', text: 'First, with one mark', depth: 0 },
    { kind: 'item', text: '☑ Nested & done', depth: 1 },
    { kind: 'item', text: 'Numbered', depth: 0 },
    { kind: 'code', text: 'const a = **b;' },
    { kind: 'text', text: 'Who · Can' },
    { kind: 'text', text: 'Owner · write' },
  ]);
});

const REVIEWED = `Short text.

## Recordings

<!-- sakuga-review:start -->
<h2>Kentō · Confidence score: 4/5 <img alt="4/5" src="https://review.example.com/4.svg"></h2>

Safe to merge.
One **minor** note.

<h3>To fix</h3>
1. A finding
<!-- sakuga-review:end -->
<details><summary>Logs</summary>

long

</details>`;

test('the sections of the bots, the folded parts and the empty headings are not in the description', () => {
  assert.deepEqual(blocksOf(REVIEWED), [{ kind: 'text', text: 'Short text.' }]);
  assert.deepEqual(blocksOf(''), []);
  assert.deepEqual(blocksOf('Text <!-- not closed'), [{ kind: 'text', text: 'Text' }]);
});

test('the note of Kentō is the text under its score', () => {
  assert.equal(reviewNote(REVIEWED), 'Safe to merge. One minor note.');
  assert.equal(reviewNote('No review'), undefined);
});

test('a text of the maximum size of GitHub does not stop the screen', () => {
  const start = performance.now();
  for (const text of ['[', '![', '`', '<', '**', '_a ', '<!-- ', '| '])
    blocksOf(text.repeat(Math.ceil(65_536 / text.length)));
  assert.ok(performance.now() - start < 2_000);
});
