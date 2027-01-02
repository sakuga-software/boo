import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPull } from './pull';

test('a quick and short move has all its speed', () => {
  const pull = createPull();
  pull.start(100, 0);
  pull.move(130, 20);
  pull.move(160, 40);
  assert.equal(pull.speed(45), 1_500);
});

test('the speed is the one of the end of a long move', () => {
  const pull = createPull();
  pull.start(0, 0);
  for (let at = 10; at <= 500; at += 10) pull.move(at, at);
  for (let at = 510; at <= 700; at += 10) pull.move(500 - (at - 500) * 2, at);
  assert.equal(pull.speed(700), -2_000);
});

test('a finger that waits before it leaves, or that does not move, has no speed', () => {
  const pull = createPull();
  pull.start(0, 0);
  pull.move(60, 30);
  assert.equal(pull.speed(200), 0);
  pull.start(10, 1_000);
  assert.equal(pull.speed(1_010), 0);
});
