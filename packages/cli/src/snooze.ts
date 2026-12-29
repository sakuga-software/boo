/** The hour at which a snooze to another day ends. */
const MORNING = 9;

const inMinutes = (now: Date, minutes: number) => new Date(now.getTime() + minutes * 60_000);

const morningIn = (now: Date, days: number) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, MORNING);

/** A way to set the end of a snooze: ← → pick it, and ↑ ↓ change its amount. */
export interface SnoozeOption {
  id: string;
  /** The amounts that ↑ ↓ go through. */
  start: number;
  step: number;
  max: number;
  label: (amount: number) => string;
  until: (now: Date, amount: number) => Date;
}

export const SNOOZE_OPTIONS: readonly SnoozeOption[] = [
  {
    id: 'minutes',
    start: 30,
    step: 5,
    max: 55,
    label: (amount) => `${amount} min`,
    until: (now, amount) => inMinutes(now, amount),
  },
  {
    id: 'hours',
    start: 1,
    step: 1,
    max: 23,
    label: (amount) => `${amount} h`,
    until: (now, amount) => inMinutes(now, amount * 60),
  },
  {
    id: 'days',
    start: 1,
    step: 1,
    max: 30,
    label: (amount) => (amount === 1 ? 'tomorrow' : `in ${amount} days`),
    until: morningIn,
  },
  {
    id: 'mondays',
    start: 1,
    step: 1,
    max: 8,
    label: (amount) => (amount === 1 ? 'Monday' : `Monday +${amount - 1} wk`),
    until: (now, amount) => morningIn(now, ((8 - now.getDay()) % 7 || 7) + (amount - 1) * 7),
  },
];

/** The option that the choice shows first. Its start amount is also the snooze of `z`. */
const FIRST_OPTION = 1;

/** The choice of the end of a snooze. Each option keeps its amount when the user goes to another one. */
export interface SnoozeDraft {
  option: number;
  amounts: readonly number[];
}

export const newSnooze = (): SnoozeDraft => ({
  option: FIRST_OPTION,
  amounts: SNOOZE_OPTIONS.map(({ start }) => start),
});

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const changeOption = (draft: SnoozeDraft, step: number): SnoozeDraft => ({
  ...draft,
  option: clamp(draft.option + step, 0, SNOOZE_OPTIONS.length - 1),
});

export function changeAmount(draft: SnoozeDraft, direction: 1 | -1): SnoozeDraft {
  const { step, max } = SNOOZE_OPTIONS[draft.option]!;
  const amount = clamp(draft.amounts[draft.option]! + direction * step, step, max);
  return { ...draft, amounts: draft.amounts.with(draft.option, amount) };
}

export const snoozeEnd = ({ option, amounts }: SnoozeDraft, now: Date): Date =>
  SNOOZE_OPTIONS[option]!.until(now, amounts[option]!);

type Snoozed = Readonly<Record<string, string>> | undefined;

export function snoozedUntil(snoozed: Snoozed, key: string, now: Date): Date | undefined {
  const until = snoozed?.[key];
  return until && Date.parse(until) > now.getTime() ? new Date(until) : undefined;
}

/** The time that a snooze ends, with the day or the date if it is not soon: "14:30", "Mon 09:00", "Mon 11 Jan 09:00". */
export function formatUntil(until: Date, now: Date): string {
  const time = until.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (until.toDateString() === now.toDateString()) return time;
  const weekday = until.toLocaleDateString('en-GB', { weekday: 'short' });
  // From the seventh day, the name of the day alone names a nearer day too.
  if (until < morningIn(now, 7)) return `${weekday} ${time}`;
  return `${weekday} ${until.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}
