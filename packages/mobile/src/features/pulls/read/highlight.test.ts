import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffRows } from './diff';
import { linesOfCode, spansOf } from './highlight';
import { languageOf } from './languages';

const inks = (path: string, text: string) =>
  linesOfCode(text, languageOf(path)!)
    .flat()
    .flatMap(({ text: part, ink }) => (ink ? [[part.trim(), ink]] : []));
const has = (path: string, text: string, ...wanted: [string, string][]) => {
  const found = inks(path, text).map(String);
  for (const pair of wanted) assert.ok(found.includes(String(pair)), `${path}: ${pair} in ${found.join(' | ')}`);
};

test('each language has its colors', () => {
  has('a.ts', "const a: Foo = 'x'; // note", ['const', 'keyword'], ["'x'", 'string'], ['// note', 'comment']);
  has('a.tsx', 'return <View style={a}>{run(1)}</View>;', ['return', 'keyword'], ['style', 'name'], ['run', 'name']);
  has('a.sql', 'create table tokens (id text);', ['create', 'keyword']);
  has('ci.yml', 'name: "CI" # note', ['name', 'name'], ['"CI"', 'string'], ['# note', 'comment']);
  has('package.json', '{ "a": 1, "b": true }', ['"a"', 'name'], ['1', 'number'], ['true', 'number']);
  has('a.py', 'def run(): return None', ['def', 'keyword'], ['run', 'name']);
  has('a.css', '.a { color: red !important; }', ['.a', 'name'], ['color', 'name']);
  has('Dockerfile', 'FROM node:24', ['FROM', 'keyword']);
  for (const path of [
    'a.sh',
    'a.go',
    'a.rs',
    'a.java',
    'a.kt',
    'a.swift',
    'a.rb',
    'a.toml',
    'a.graphql',
    'a.html',
    'a.scss',
  ])
    assert.ok(inks(path, 'if "a" { return 1 } # <a b="c">').length > 0, path);
});

test('a file with no known language is a plain text', () => {
  for (const path of ['a.png', 'LICENSE', 'a.constructor', 'src/ts', 'notes.md'])
    assert.equal(languageOf(path), undefined, path);
  assert.deepEqual(spansOf(diffRows('+const a = 1;'), undefined), [[{ text: 'const a = 1;' }]]);
});

test('the colors never change the text, also when a line has a changed part', () => {
  const patch = [
    '@@ -1,4 +1,5 @@',
    '  * The end of a comment that started before.',
    '  */',
    "-const color = '#fff';",
    '+const color = palette.surface;',
    '+const text = `a ${b} `;',
    ' ',
  ].join('\n');
  for (const path of ['a.ts', 'a.css', 'a.py', 'a.txt']) {
    const rows = diffRows(patch);
    const spans = spansOf(rows, languageOf(path));
    assert.deepEqual(
      spans.map((line) => line.map(({ text }) => text).join('')),
      rows.map(({ text }) => text),
    );
    assert.equal(
      spans[3]!
        .filter(({ changed }) => changed)
        .map(({ text }) => text)
        .join(''),
      'palette.surface',
    );
  }
  assert.equal(spansOf(diffRows(patch), 'typescript')[0]![0]!.ink, 'comment');
});

test('a removed line does not change the colors of the lines after it', () => {
  const spans = spansOf(diffRows('-const a = `open\n+const a = 1;\n const b = 2;'), 'typescript');
  assert.equal(spans[1]!.find(({ text }) => text === '1')?.ink, 'number');
  assert.equal(spans[2]!.find(({ text }) => text === '2')?.ink, 'number');
});
