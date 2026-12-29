/** The hour at which a snooze to another day ends. */
const MORNING = 9;

const inMinutes = (minutes: number) => (now: Date) => new Date(now.getTime() + minutes * 60_000);

const morningIn = (now: Date, days: number) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, MORNING);

export interface SnoozeChoice {
  key: string;
  label: string;
  until: (now: Date) => Date;
}

/** The snooze of a short press. */
export const DEFAULT_SNOOZE: SnoozeChoice = { key: '2', label: '1 h', until: inMinutes(60) };

export const SNOOZE_CHOICES: readonly SnoozeChoice[] = [
  { key: '1', label: '30 min', until: inMinutes(30) },
  DEFAULT_SNOOZE,
  { key: '3', label: '4 h', until: inMinutes(240) },
  { key: '4', label: 'tomorrow', until: (now) => morningIn(now, 1) },
  { key: '5', label: 'Monday', until: (now) => morningIn(now, (8 - now.getDay()) % 7 || 7) },
];

/**
 * A terminal does not report that a key stays down: it sends the character again, after a first delay
 * that the system sets. Two presses closer than this time count as one long press.
 */
export const HOLD_MS = 700;

type Snoozed = Readonly<Record<string, string>> | undefined;

export function snoozedUntil(snoozed: Snoozed, key: string, now: Date): Date | undefined {
  const until = snoozed?.[key];
  return until && Date.parse(until) > now.getTime() ? new Date(until) : undefined;
}

/** The time that a snooze ends, with the day if it is not today: "14:30", "Mon 09:00". */
export function formatUntil(until: Date, now: Date): string {
  const time = until.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (until.toDateString() === now.toDateString()) return time;
  return `${until.toLocaleDateString('en-GB', { weekday: 'short' })} ${time}`;
}
