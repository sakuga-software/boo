import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon } from '../ui/icon';
import { Label } from '../ui/kit';
import type { Palette } from '../ui/theme';
import { pieceAt, sceneOf, type Point, type Scene, type Shape } from './scene';
import {
  arrangeWorld,
  createWorld,
  faceWorld,
  resizeWorld,
  stepWorld,
  syncWorld,
  turnBehind,
  turnWorld,
  waitingBehind,
  type Item,
  type Kind,
  type World,
} from './world';
import { restoreWorld, type SavedBlock } from './memory';
import type { Skin } from './skins';

/**
 * The colors of the pieces. Blue is a pull request that moves with no help, grey a draft. The red is dark and
 * the green is light: with the same light, a color-blind person sees no difference.
 */
export const PIECE_COLORS: Record<'light' | 'dark', Record<Kind | 'gap' | 'glyph', string>> = {
  dark: {
    needs: '#F2483F',
    ready: '#8BE58F',
    progress: '#4A9DF5',
    draft: '#6F6B78',
    merged: '#5E3FA8',
    gap: '#0A080E',
    glyph: '#120F18',
  },
  light: {
    needs: '#E2382F',
    ready: '#6FD37C',
    progress: '#5AA5F5',
    draft: '#CDC9D6',
    merged: '#6A47BD',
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
        stroke={paint.kind === 'needs' ? '#FFFFFF' : colors.glyph}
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
  arrangement: number;
  skin: Skin;
  /** The count of slow frames. After a few, a block that moves has no windows: they come back when it stops. */
  slow: number;
  /** The block has the list of now, not the one that the person left. */
  synced: boolean;
  timer?: ReturnType<typeof setTimeout>;
  onRest?: (world: World) => void;
}

/** The person sees the block as they left it, before the changes come. */
const REPLAY_MS = 700;
const SLOW_MS = 40;
const SLOW_FRAMES = 4;
/** A turned block goes back to the face where the most pieces wait for the person. */
const FACE_MS = 5_000;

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
  arrangement,
  skin,
  saved,
  partial,
  onRest,
}: {
  /** Undefined: the list is not complete yet, and the block waits. */
  items: readonly Item[] | undefined;
  width: number;
  height: number;
  label: string;
  palette: Palette;
  onOpen: (key: string) => void;
  /** The finger is on the block: the page must not scroll under it. */
  onHold: (held: boolean) => void;
  /** A new number builds the block again, at other places. */
  arrangement: number;
  skin: Skin;
  /** The block that the person left: it shows first, then the changes come. */
  saved: SavedBlock | undefined;
  /** The list misses some merges: a piece that is not in it stays. */
  partial: boolean;
  /** The block does not move any more. */
  onRest: (world: World) => void;
}) {
  const [scene, setScene] = useState(EMPTY);
  const [behind, setBehind] = useState(0);
  const engine = useRef<Engine>({
    last: 0,
    dragged: false,
    calm: false,
    finger: [0, 0],
    arrangement: 0,
    skin,
    slow: 0,
    synced: false,
  });
  useEffect(() => {
    engine.current.onRest = onRest;
  }, [onRest]);
  const [run] = useState(() => () => {
    const state = engine.current;
    if (state.frame !== undefined) return;
    state.last = performance.now();
    const step = (now: number) => {
      const { world } = state;
      state.frame = undefined;
      if (!world) return;
      if (now - state.last > SLOW_MS && state.slow < SLOW_FRAMES) state.slow++;
      const dt = Math.min(0.032, Math.max(0.001, (now - state.last) / 1000));
      state.last = now;
      const moves = stepWorld(world, dt, state.calm, state.dragged);
      const isMoving = moves || state.dragged;
      setScene(sceneOf(world, state.skin, !isMoving || state.slow < SLOW_FRAMES));
      setBehind(waitingBehind(world).length);
      if (isMoving) state.frame = requestAnimationFrame(step);
      else if (state.synced) state.onRest?.(world);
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
      clearTimeout(state.timer);
    };
  }, [run]);

  useEffect(() => {
    const state = engine.current;
    const screen = { width, height };
    let wait = 0;
    if (!state.world) {
      if (saved) state.world = restoreWorld(saved, screen);
      else if (items) state.world = createWorld(items, screen);
      else return;
      state.synced = !saved;
      wait = saved ? REPLAY_MS : 0;
    }
    const { world } = state;
    if (world.screen.width !== width || world.screen.height !== height) resizeWorld(world, screen);
    run();
    if (!items) return;
    const sync = () => {
      if (state.arrangement !== arrangement) arrangeWorld(world, items);
      else syncWorld(world, items, partial);
      state.arrangement = arrangement;
      state.synced = true;
      run();
    };
    if (wait === 0) return sync();
    const timer = setTimeout(sync, wait);
    return () => clearTimeout(timer);
  }, [items, width, height, arrangement, saved, partial, run]);

  useEffect(() => {
    if (engine.current.skin === skin) return;
    engine.current.skin = skin;
    run();
  }, [skin, run]);

  const start = ({ nativeEvent }: GestureResponderEvent) => {
    engine.current.finger = [nativeEvent.pageX, nativeEvent.pageY];
    clearTimeout(engine.current.timer);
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
  const faceLater = () => {
    const state = engine.current;
    clearTimeout(state.timer);
    state.timer = setTimeout(() => {
      if (!state.world || state.dragged) return;
      faceWorld(state.world);
      run();
    }, FACE_MS);
  };
  const end = ({ nativeEvent }: GestureResponderEvent) => {
    const wasDragged = engine.current.dragged;
    engine.current.dragged = false;
    onHold(false);
    run();
    faceLater();
    if (wasDragged) return;
    const key = pieceAt(scene.targets, [nativeEvent.locationX, nativeEvent.locationY]);
    if (key) onOpen(key);
  };
  const cancel = () => {
    engine.current.dragged = false;
    onHold(false);
    run();
    faceLater();
  };

  const showBehind = () => {
    const state = engine.current;
    if (!state.world) return;
    clearTimeout(state.timer);
    turnBehind(state.world);
    run();
    faceLater();
  };

  return (
    <View style={{ width, height }}>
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
            {scene.shapes.map((shape, index) => (
              // The order changes at each turn. With the index as the key, a frame makes and destroys no native view.
              <ShapePath key={index} shape={shape} scheme={palette.scheme} />
            ))}
          </Svg>
        </View>
      </View>
      {behind > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Turn the block: ${behind} more behind`}
          onPress={showBehind}
          style={({ pressed }) => [styles.behind, pressed && styles.pressed]}
        >
          <Icon name="turn" size={16} color={palette.accent} strokeWidth={2.2} />
          <Label weight={600} size={13} color={palette.accentText}>
            {`${behind} behind`}
          </Label>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  behind: {
    position: 'absolute',
    right: 12,
    top: 0,
    height: 44,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pressed: { opacity: 0.6 },
});
