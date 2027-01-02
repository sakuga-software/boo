import type { Color } from '../../skins';
import type { Mood } from './painter';

// The sky follows the hour and the season of the phone.

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** The season of a day, for the north of the world. */
export function seasonOf(date: Date): Season {
  const month = date.getMonth();
  if (month < 2 || month === 11) return 'winter';
  if (month < 5) return 'spring';
  return month < 8 ? 'summer' : 'autumn';
}

export const hourOf = (date: Date): number => date.getHours() + date.getMinutes() / 60;

/** The moods of a day, in order. The first one is at 0 and the last one at 24, so that the day has no jump. */
export type Day = readonly (readonly [hour: number, mood: Mood])[];

const between = (from: number, to: number, part: number) => from + (to - from) * part;
const mixed = <T extends readonly number[]>(from: T, to: T, part: number) =>
  from.map((value, index) => between(value, to[index]!, part)) as unknown as T;

/** The sky and the light of an hour. Between two moods, each color goes from one to the other. */
export function moodAt(day: Day, hour: number): Mood {
  const after = day.findIndex(([at]) => at > hour);
  const [from, a] = day[after - 1] ?? day[0]!;
  const [to, b] = day[after] ?? day[day.length - 1]!;
  const linear = to > from ? (hour - from) / (to - from) : 0;
  const part = linear * linear * (3 - 2 * linear);
  const color = (name: keyof Mood) => mixed(a[name] as Color, b[name] as Color, part);
  const number = (name: 'night' | 'stars') => between(a[name], b[name], part);
  return {
    top: color('top'),
    mid: color('mid'),
    low: color('low'),
    cloud: color('cloud'),
    shade: color('shade'),
    hill: color('hill'),
    sun: color('sun'),
    sky: color('sky'),
    ground: color('ground'),
    fog: color('fog'),
    night: number('night'),
    stars: number('stars'),
    lean: mixed(a.lean, b.lean, part),
    ...discOf(a, b, part),
  };
}

/** The sun goes down before the moon comes. When it is high, it leaves by the side: the title of the app is over it. */
function discOf(a: Mood, b: Mood, part: number): Pick<Mood, 'at' | 'size' | 'disc'> {
  const { at, size, disc } = part > 0.5 ? b : a;
  if (a.at.join() === b.at.join()) return { at, size, disc };
  const away = 1 - Math.abs(part * 2 - 1);
  return { at: at[1] > 0.4 ? [at[0], at[1] + away * 0.5] : [at[0] + away * 0.5, at[1]], size, disc };
}
