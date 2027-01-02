import { memo } from 'react';
import Svg, { G, Path } from 'react-native-svg';
import { PIECE_COLORS } from '@/features/block/home/block-view';
import type { Kind } from '@/features/block/world/world';
import type { Palette } from '@/ui/theme';
import { cellsOf, drawingOf, type Shade } from './piece';

/** The largest side of a cube, in points: a piece of two cubes must look smaller than one of twelve. */
const MAX_CUBE = 0.3;
const GAP = 0.06;

const LIGHT: Record<Shade, number> = { top: 1.14, left: 0.86, right: 0.64 };

function shaded(hex: string, light: number): string {
  const part = (start: number) => Math.min(255, Math.round(parseInt(hex.slice(start, start + 2), 16) * light));
  return `rgb(${part(1)},${part(3)},${part(5)})`;
}

export interface PieceShape {
  title: string;
  number: number;
  /** Undefined: nobody knows the size. */
  lines?: number;
  kind: Kind;
}

/** The piece of a merge, as the history of the relay gives it. */
export const mergedPiece = ({
  title,
  number,
  changes,
}: {
  title: string;
  number: number;
  changes?: { additions: number; deletions: number } | null;
}): PieceShape => ({
  title,
  number,
  kind: 'merged',
  ...(changes && { lines: changes.additions + changes.deletions }),
});

/** The piece of a pull request, as the block draws it, in a square of `size` points. Hidden from the screen reader. */
export const PieceView = memo(function PieceView({
  title,
  number,
  lines,
  kind,
  size,
  palette,
}: PieceShape & { size: number; palette: Palette }) {
  const { paths, width, height } = drawingOf(cellsOf({ title, number, lines }));
  const cube = Math.min(size * MAX_CUBE, size / (width + GAP), size / (height + GAP));
  const color = PIECE_COLORS[palette.scheme][kind];
  return (
    <Svg width={size} height={size} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <G x={(size - width * cube) / 2} y={(size - height * cube) / 2} scale={cube}>
        {paths.map(({ shade, d }, index) => (
          <Path
            key={index}
            d={d}
            fill={shaded(color, LIGHT[shade])}
            stroke={palette.surface}
            strokeWidth={GAP}
            strokeLinejoin="round"
          />
        ))}
      </G>
    </Svg>
  );
});
