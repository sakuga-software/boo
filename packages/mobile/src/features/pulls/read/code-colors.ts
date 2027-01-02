import type { Ink } from './highlight';
import { tint, type Palette } from '@/ui/theme';

/**
 * The colors of the code. None is red or green: these two say what the diff adds and removes. Each one gives 4.5:1 or
 * more on the ground of each kind of line.
 */
export const INK_COLORS: Record<Palette['scheme'], Record<Ink, string>> = {
  dark: {
    keyword: '#C9B2FF',
    string: '#F0C27A',
    number: '#F5A8D0',
    name: '#8CC8FF',
    type: '#7ADCD3',
    comment: '#BFB8CE',
  },
  light: {
    keyword: '#6425C4',
    string: '#7A4300',
    number: '#982367',
    name: '#0A4FA3',
    type: '#0A565E',
    comment: '#575068',
  },
};

const GROUNDS = { dark: { line: 0.13, part: 0.26 }, light: { line: 0.1, part: 0.2 } } as const;

/** The ground of a line that the diff adds or removes, and of the part of it that changed. */
export const changeGround = (palette: Palette, kind: 'add' | 'del', what: 'line' | 'part') =>
  tint(palette.tones[kind === 'add' ? 'green' : 'red'], GROUNDS[palette.scheme][what]);
