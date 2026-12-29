import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  changeAmount,
  changeOption,
  formatUntil,
  newSnooze,
  SNOOZE_OPTIONS,
  snoozedUntil,
  snoozeEnd,
} from './snooze.js';

const end = (id: string, amount: number, now: Date) =>
  SNOOZE_OPTIONS.find((option) => option.id === id)!.until(now, amount);

test('a snooze to another day ends at 9:00, and Monday is always a later day', () => {
  const friday = new Date(2027, 0, 1, 18, 20);
  assert.deepEqual(end('hours', 4, friday), new Date(2027, 0, 1, 22, 20));
  assert.deepEqual(end('days', 1, friday), new Date(2027, 0, 2, 9));
  assert.deepEqual(end('mondays', 1, friday), new Date(2027, 0, 4, 9));
  assert.deepEqual(end('mondays', 2, friday), new Date(2027, 0, 11, 9));
  assert.deepEqual(end('mondays', 1, new Date(2027, 0, 3, 10)), new Date(2027, 0, 4, 9));
  assert.deepEqual(end('mondays', 1, new Date(2027, 0, 4, 8)), new Date(2027, 0, 11, 9));
});

test('the choice starts at 1 h, keeps the amount of each option, and stops at the limits', () => {
  const now = new Date(2027, 0, 1, 10);
  const draft = newSnooze();
  assert.deepEqual(snoozeEnd(draft, now), new Date(2027, 0, 1, 11));
  assert.deepEqual(changeAmount(draft, -1), draft);
  const minutes = changeOption(changeAmount(draft, 1), -1);
  assert.deepEqual(snoozeEnd(changeAmount(minutes, 1), now), new Date(2027, 0, 1, 10, 35));
  assert.deepEqual(changeOption(minutes, -1), minutes);
  assert.deepEqual(snoozeEnd(changeOption(minutes, 1), now), new Date(2027, 0, 1, 12));
  assert.equal(changeOption(draft, 9).option, SNOOZE_OPTIONS.length - 1);
});

test('a snooze ends at its time, and shows its day or its date only if it needs it', () => {
  const now = new Date(2027, 0, 1, 10);
  const until = new Date(2027, 0, 1, 11, 30);
  const snoozed = { 'acme/web#1': until.toISOString() };
  assert.deepEqual(snoozedUntil(snoozed, 'acme/web#1', now), until);
  assert.equal(snoozedUntil(snoozed, 'acme/web#2', now), undefined);
  assert.equal(snoozedUntil(snoozed, 'acme/web#1', until), undefined);
  assert.equal(formatUntil(until, now), '11:30');
  assert.equal(formatUntil(new Date(2027, 0, 4, 9), now), 'Mon 09:00');
  assert.equal(formatUntil(new Date(2027, 0, 8, 9), now), 'Fri 8 Jan 09:00');
  assert.equal(formatUntil(new Date(2027, 0, 11, 9), now), 'Mon 11 Jan 09:00');
});
