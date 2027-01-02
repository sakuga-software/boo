import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeGround, INK_COLORS } from './code-colors';
import { PALETTES } from '@/ui/theme';

type Color = [number, number, number];
const rgb = (hex: string) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)) as Color;
const over = (tinted: string, ground: Color): Color => {
  const [red, green, blue, alpha] = tinted.match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
  return [red, green, blue].map((part, i) => part * alpha + ground[i]! * (1 - alpha)) as Color;
};
const luminance = (color: Color) => {
  const [red, green, blue] = color.map((part) => {
    const channel = part / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as Color;
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
const contrast = (a: Color, b: Color) => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

test('each color of the code gives 4.5:1 or more on a line, on a changed line and on its changed part', () => {
  for (const scheme of ['dark', 'light'] as const) {
    const palette = PALETTES[scheme];
    const page = rgb(palette.surface);
    const grounds: Record<string, Color> = { same: page };
    for (const kind of ['add', 'del'] as const) {
      const line = over(changeGround(palette, kind, 'line'), page);
      grounds[kind] = line;
      grounds[`${kind} part`] = over(changeGround(palette, kind, 'part'), line);
    }
    for (const [ink, color] of Object.entries({ ...INK_COLORS[scheme], text: palette.text }))
      for (const [name, ground] of Object.entries(grounds)) {
        const ratio = contrast(rgb(color), ground);
        assert.ok(ratio >= 4.5, `${scheme} ${ink} on ${name}: ${ratio.toFixed(2)}`);
      }
  }
});
