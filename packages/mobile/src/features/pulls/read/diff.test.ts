import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diffRows } from './diff';

const marked = (patch: string) =>
  diffRows(patch).map(({ text, changed }) => (changed ? text.slice(...changed) : undefined));

test('a hunk keeps its function, and its lines lose their mark and the indentation that they all have', () => {
  assert.deepEqual(
    diffRows(
      '@@ -1,2 +1,2 @@ function a() {\n     same\n\n-      old\n+\tnew\n\\ No newline at end of file\n@@ -9 +9 @@\n x',
    ),
    [
      { kind: 'hunk', text: 'function a() {' },
      { kind: 'same', text: '  same' },
      { kind: 'same', text: '' },
      { kind: 'del', text: '    old' },
      { kind: 'add', text: 'new' },
      { kind: 'hunk', text: '' },
      { kind: 'same', text: 'x' },
    ],
  );
});

test('a changed line shows the full words that changed', () => {
  assert.deepEqual(marked("-const color = '#ffffff';\n+const color = palette.surface;"), [
    "'#ffffff'",
    'palette.surface',
  ]);
  // Only new text: nothing of the old line is different.
  assert.deepEqual(marked('-  return userName;\n+  return userNames;'), [undefined, 'userNames']);
  assert.deepEqual(marked('-call(a);\n+call(a, b);'), [undefined, ', b']);
});

test('lines that are not the same line get no mark', () => {
  assert.deepEqual(marked('-const a = 1;\n+export function b() {}'), [undefined, undefined]);
  assert.deepEqual(marked('-const a = 1;\n+const a = 2;\n+function b() {}'), ['1', '2', undefined]);
  assert.deepEqual(diffRows('@@ -0,0 +1 @@\n+a'), [{ kind: 'add', text: 'a' }]);
  assert.deepEqual(diffRows(''), [{ kind: 'same', text: '' }]);
});
