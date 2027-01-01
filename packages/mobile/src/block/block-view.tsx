import { isDevice } from 'expo-device';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Image, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Icon } from '../ui/icon';
import { Label } from '../ui/kit';
import { PALETTES, type Palette } from '../ui/theme';
import { createRenderer, type Renderer } from './gl';
import { pieceAt, targetsOf, type Point } from './pick';
import { atlasOf, loadAtlas, skyOf } from './skin-files';
import { createStage, type Colors } from './stage';
import {
  arrangeWorld,
  createWorld,
  dressWorld,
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
import type { Color, Skin } from './skins';

/**
 * The colors of the pieces. Blue is a pull request that moves with no help, grey a draft. The red is dark and
 * the green is light: with the same light, a color-blind person sees no difference.
 */
export const PIECE_COLORS: Record<'light' | 'dark', Record<Kind | 'gap', string>> = {
  dark: {
    needs: '#F2483F',
    ready: '#8BE58F',
    progress: '#4A9DF5',
    draft: '#6F6B78',
    merged: '#5E3FA8',
    gap: '#0A080E',
  },
  light: {
    needs: '#E2382F',
    ready: '#6FD37C',
    progress: '#5AA5F5',
    draft: '#CDC9D6',
    merged: '#6A47BD',
    gap: '#7D7194',
  },
};

const partsOf = (hex: string): Color => {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
};
const COLORS: Record<'light' | 'dark', Colors> = { light: colorsOf('light'), dark: colorsOf('dark') };

function colorsOf(scheme: 'light' | 'dark'): Colors {
  const { needs, ready, progress, draft, merged, gap } = PIECE_COLORS[scheme];
  return {
    needs: partsOf(needs),
    ready: partsOf(ready),
    progress: partsOf(progress),
    draft: partsOf(draft),
    merged: partsOf(merged),
    line: partsOf(gap),
  };
}

/** The simulator draws with no graphics chip: smooth edges make it 4 times slower. */
const SAMPLES = isDevice ? 4 : 0;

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
  /** The view is on the screen: after that, its graphics context is gone. */
  isOpen: boolean;
  /** The skin whose picture is in the graphics chip. */
  painted: Skin;
  scheme: Palette['scheme'];
  chip?: { gl: ExpoWebGLRenderingContext; renderer: Renderer; stage: ReturnType<typeof createStage> };
  /** The block has the list of now, not the one that the person left. */
  synced: boolean;
  timer?: ReturnType<typeof setTimeout>;
  onRest?: (world: World) => void;
}

/** The person sees the block as they left it, before the changes come. */
const REPLAY_MS = 700;
/** A turned block goes back to the face where the most pieces wait for the person. */
const FACE_MS = 5_000;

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
  const [painted, setPainted] = useState<Skin>('plain');
  const [hasChip, setHasChip] = useState(false);
  const [behind, setBehind] = useState(0);
  const engine = useRef<Engine>({
    last: 0,
    dragged: false,
    calm: false,
    finger: [0, 0],
    arrangement: 0,
    skin,
    isOpen: true,
    painted: 'plain',
    scheme: palette.scheme,
    synced: false,
  });
  useEffect(() => {
    engine.current.onRest = onRest;
  }, [onRest]);
  const [run] = useState(() => () => {
    const state = engine.current;
    if (state.frame !== undefined || !state.isOpen) return;
    state.last = performance.now();
    const step = (now: number) => {
      const { world } = state;
      state.frame = undefined;
      if (!world) return;
      const dt = Math.min(0.032, Math.max(0.001, (now - state.last) / 1000));
      state.last = now;
      const moves = stepWorld(world, dt, state.calm, state.dragged);
      const isMoving = moves || state.dragged;
      const { chip, painted: look } = state;
      if (chip) {
        const { drawingBufferWidth: wide, drawingBufferHeight: high } = chip.gl;
        const atlas = look === 'plain' ? undefined : atlasOf(look);
        chip.stage.draw(world, look, atlas, COLORS[look === 'plain' ? state.scheme : 'dark'], {
          width: wide,
          height: high,
        });
        // `getError` waits for the chip. Without it, a slow chip gets frames faster than it draws them, and the screen is late.
        chip.gl.getError();
        chip.gl.endFrameEXP();
      }
      setBehind(waitingBehind(world).length);
      if (isMoving) state.frame = requestAnimationFrame(step);
      else if (state.synced) state.onRest?.(world);
    };
    state.frame = requestAnimationFrame(step);
  });

  useEffect(() => {
    const state = engine.current;
    let mounted = true;
    state.isOpen = true;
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
      state.isOpen = false;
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
      if (state.painted !== 'plain') dressWorld(state.world, true);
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
    const state = engine.current;
    state.scheme = palette.scheme;
    run();
  }, [palette.scheme, run]);

  // The block keeps its look until the picture of the next skin is ready.
  useEffect(() => {
    const state = engine.current;
    state.skin = skin;
    if (!hasChip) return;
    const show = (source?: Awaited<ReturnType<typeof loadAtlas>>) => {
      if (state.skin !== skin || !state.chip || !state.isOpen) return;
      state.chip.renderer.setAtlas(source);
      state.painted = skin;
      if (state.world) dressWorld(state.world, skin !== 'plain');
      setPainted(skin);
      run();
    };
    if (skin === 'plain') show();
    else void loadAtlas(skin).then(show, () => {});
  }, [skin, hasChip, run]);

  const openChip = (gl: ExpoWebGLRenderingContext) => {
    const renderer = createRenderer(gl);
    engine.current.chip = { gl, renderer, stage: createStage(renderer) };
    setHasChip(true);
    run();
  };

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
    const { world } = engine.current;
    const key = world && pieceAt(targetsOf(world), [nativeEvent.locationX, nativeEvent.locationY]);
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

  const on = painted === 'plain' ? palette : PALETTES.dark;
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
        {painted === 'plain' ? null : (
          <Image
            source={skyOf(painted)}
            resizeMode="cover"
            style={[StyleSheet.absoluteFill, { width, height }, palette.scheme === 'light' && styles.card]}
          />
        )}
        <GLView pointerEvents="none" style={StyleSheet.absoluteFill} msaaSamples={SAMPLES} onContextCreate={openChip} />
      </View>
      {behind > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Turn the block: ${behind} more behind`}
          onPress={showBehind}
          style={({ pressed }) => [styles.behind, painted !== 'plain' && styles.chip, pressed && styles.pressed]}
        >
          <Icon name="turn" size={16} color={on.accent} strokeWidth={2.2} />
          <Label weight={600} size={13} color={on.accentText}>
            {`${behind} behind`}
          </Label>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24 },
  chip: { top: 8, height: 36, borderRadius: 18, paddingHorizontal: 12, backgroundColor: 'rgba(15,13,20,0.62)' },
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
