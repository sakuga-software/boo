import Svg, { Circle, Path } from 'react-native-svg';
import { GHOST } from './icons';
import type { Palette } from './theme';

/** The ghost of boo: its eyes are open, or closed when nothing needs the person. */
export function Ghost({ palette, size, resting = false }: { palette: Palette; size: number; resting?: boolean }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={GHOST.body} stroke={palette.accent} strokeWidth={resting ? 1.6 : 1.8} strokeLinejoin="round" />
      {resting ? (
        <Path d={GHOST.restingEyes} stroke={palette.ghostEye} strokeWidth={1.6} strokeLinecap="round" />
      ) : (
        GHOST.eyes.map(([cx, cy, r]) => <Circle key={cx} cx={cx} cy={cy} r={r} fill={palette.ghostEye} />)
      )}
    </Svg>
  );
}
