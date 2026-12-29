import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatUntil, SNOOZE_CHOICES, snoozedUntil } from './snooze.js';

const end = (label: string, now: Date) => SNOOZE_CHOICES.find((choice) => choice.label === label)!.until(now);

test('a snooze to another day ends at 9:00, and Monday is always a later day', () => {
  const friday = new Date(2027, 0, 1, 18, 20);
  assert.deepEqual(end('4 h', friday), new Date(2027, 0, 1, 22, 20));
  assert.deepEqual(end('tomorrow', friday), new Date(2027, 0, 2, 9));
  assert.deepEqual(end('Monday', friday), new Date(2027, 0, 4, 9));
  assert.deepEqual(end('Monday', new Date(2027, 0, 3, 10)), new Date(2027, 0, 4, 9));
  assert.deepEqual(end('Monday', new Date(2027, 0, 4, 8)), new Date(2027, 0, 11, 9));
});

test('a snooze ends at its time, and shows its day only if it is not today', () => {
  const now = new Date(2027, 0, 1, 10);
  const until = new Date(2027, 0, 1, 11, 30);
  const snoozed = { 'acme/web#1': until.toISOString() };
  assert.deepEqual(snoozedUntil(snoozed, 'acme/web#1', now), until);
  assert.equal(snoozedUntil(snoozed, 'acme/web#2', now), undefined);
  assert.equal(snoozedUntil(snoozed, 'acme/web#1', until), undefined);
  assert.equal(formatUntil(until, now), '11:30');
  assert.equal(formatUntil(new Date(2027, 0, 4, 9), now), 'Mon 09:00');
});
