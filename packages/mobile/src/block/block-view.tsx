import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Palette } from '../ui/theme';
import { pieceAt, sceneOf, type Point, type Scene, type Shape } from './scene';
import { createWorld, stepWorld, syncWorld, turnWorld, type Item, type Kind, type World } from './world';

/** The colors of the pieces. Blue is a pull request that moves with no help, grey a draft. */
export const PIECE_COLORS: Record<'light' | 'dark', Record<Kind | 'gap' | 'glyph', string>> = {
  dark: {
    needs: '#FF7168',
    ready: '#4CC65F',
    progress: '#4A9DF5',
    draft: '#6A6674',
    merged: '#7A58C4',
    gap: '#0A080E',
    glyph: '#120F18',
  },
  light: {
    needs: '#FF6A5F',
    ready: '#43BE5B',
    progress: '#62ABF7',
    draft: '#CDC9D6',
    merged: '#8460D2',
    gap: '#7D7194',
    glyph: '#1C1726',
  },
};

/** A color with more light (`light` over 1) or less. */
function lit(hex: string, light: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const part = (color: number) => Math.round(light <= 1 ? color * light : color + (255 - color) * (light - 1));
  return `rgb(${part(value >> 16)},${part((value >> 8) & 255)},${part(value & 255)})`;
}

function ShapePath({ shape, scheme }: { shape: Shape; scheme: Palette['scheme'] }) {
  const { paint, d, line, opacity } = shape;
  const colors = PIECE_COLORS[scheme];
  if (paint.type === 'glyph')
    return (
      <Path
        d={d}
        stroke={colors.glyph}
        strokeWidth={line}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        opacity={opacity}
      />
    );
  const color = paint.type === 'gap' ? colors.gap : lit(colors[paint.kind], paint.light);
  return <Path d={d} fill={color} stroke={color} strokeWidth={line} strokeLinejoin="round" opacity={opacity} />;
}

// A move under this distance is a tap.
const TAP = 7;
interface Engine {
  world?: World;
  frame?: number;
  last: number;
  dragged: boolean;
  /** The phone asks for less motion. */
  calm: boolean;
  finger: Point;
}

const EMPTY: Scene = { shapes: [], targets: [] };

/**
 * The block: one piece for each pull request. The finger turns it, and a tap opens the pull request. It
 * draws a frame only while something moves.
 */
export function BlockView({
  items,
  width,
  height,
  label,
  palette,
  onOpen,
  onHold,
}: {
  items: readonly Item[];
  width: number;
  height: number;
  label: string;
  palette: Palette;
  onOpen: (key: string) => void;
  /** The finger is on the block: the page must not scroll under it. */
  onHold: (held: boolean) => void;
}) {
  const [scene, setScene] = useState(EMPTY);
  const engine = useRef<Engine>({
    last: 0,
    dragged: false,
    calm: false,
    finger: [0, 0],
  });
  const [run] = useState(() => () => {
    const state = engine.current;
    if (state.frame !== undefined) return;
    state.last = performance.now();
    const step = (now: number) => {
      const { world } = state;
      state.frame = undefined;
      if (!world) return;
      const dt = Math.min(0.032, Math.max(0.001, (now - state.last) / 1000));
      state.last = now;
      const moves = stepWorld(world, dt, state.calm, state.dragged);
      setScene(sceneOf(world));
      if (moves || state.dragged) state.frame = requestAnimationFrame(step);
    };
    state.frame = requestAnimationFrame(step);
  });

  useEffect(() => {
    const state = engine.current;
    let mounted = true;
    const setCalm = (calm: boolean) => {
      if (!mounted || state.calm === calm) return;
      state.calm = calm;
      // A piece that falls now goes to its place at once.
      run();
    };
    const read = AccessibilityInfo.addEventListener('reduceMotionChanged', setCalm);
    void AccessibilityInfo.isReduceMotionEnabled().then(setCalm, () => {});
    return () => {
      mounted = false;
      read.remove();
      if (state.frame !== undefined) cancelAnimationFrame(state.frame);
      state.frame = undefined;
    };
  }, [run]);

  useEffect(() => {
    const state = engine.current;
    const { world } = state;
    if (world && world.screen.width === width && world.screen.height === height) syncWorld(world, items);
    else state.world = createWorld(items, { width, height });
    run();
  }, [items, width, height, run]);

  const start = ({ nativeEvent }: GestureResponderEvent) => {
    engine.current.finger = [nativeEvent.pageX, nativeEvent.pageY];
    onHold(true);
  };
  const move = ({ nativeEvent }: GestureResponderEvent) => {
    const state = engine.current;
    const [dx, dy] = [nativeEvent.pageX - state.finger[0], nativeEvent.pageY - state.finger[1]];
    if (!state.world || (!state.dragged && Math.hypot(dx, dy) < TAP)) return;
    state.dragged = true;
    state.finger = [nativeEvent.pageX, nativeEvent.pageY];
    turnWorld(state.world, dx, dy);
    run();
  };
  const end = ({ nativeEvent }: GestureResponderEvent) => {
    const wasDragged = engine.current.dragged;
    engine.current.dragged = false;
    onHold(false);
    run();
    if (wasDragged) return;
    const key = pieceAt(scene.targets, [nativeEvent.locationX, nativeEvent.locationY]);
    if (key) onOpen(key);
  };
  const cancel = () => {
    engine.current.dragged = false;
    onHold(false);
    run();
  };

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{ width, height }}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={start}
      onResponderMove={move}
      onResponderRelease={end}
      onResponderTerminate={cancel}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width={width} height={height}>
          {scene.shapes.map((shape) => (
            <ShapePath key={shape.id} shape={shape} scheme={palette.scheme} />
          ))}
        </Svg>
      </View>
    </View>
  );
}
