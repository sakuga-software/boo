import { isDevice } from 'expo-device';
import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Icon } from '@/ui/icon';
import { Label } from '@/ui/kit';
import { PALETTES, type Palette } from '@/ui/theme';
import { createRenderer, type Renderer } from '../cubes/gl';
import { pieceAt, targetsOf, type Point } from '../world/pick';
import { loadRealm, realmOf } from '../realm/files';
import { createPace } from '../realm/engine/pace';
import { createRealmStage, type Rest } from '../realm/engine/stage';
import { hourOf, seasonOf } from '../realm/engine/weather';
import { createStage, type Colors } from '../cubes/stage';
import {
  arrangeWorld,
  createWorld,
  dressWorld,
  faceWorld,
  focusWorld,
  endZoom,
  resetZoom,
  resizeWorld,
  spinWorld,
  stepWorld,
  syncWorld,
  turnBehind,
  turnWorld,
  waitingBehind,
  zoomWorld,
  type Focus,
  type Item,
  type Kind,
  type World,
} from '../world/world';
import { restoreWorld, type SavedBlock } from './memory';
import { createPull } from './pull';
import { hex, type Color, type Skin } from '../skins';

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

const COLORS: Record<'light' | 'dark', Colors> = { light: colorsOf('light'), dark: colorsOf('dark') };

function colorsOf(scheme: 'light' | 'dark'): Colors {
  const { needs, ready, progress, draft, merged, gap } = PIECE_COLORS[scheme];
  return {
    needs: hex(needs),
    ready: hex(ready),
    progress: hex(progress),
    draft: hex(draft),
    merged: hex(merged),
    line: hex(gap),
  };
}

// The simulator draws with no graphics chip. It has no smooth edges there, a painted world is a small picture, and it
// moves only with the pieces.
const SAMPLES = isDevice ? 4 : 0;
const SIMULATOR_DETAIL = 0.3;

// A move under this distance is a tap.
const TAP = 10;
/** A painted world always moves: the wind, the water, the lamps. While no piece moves, it draws 30 frames in a second. */
const REST_MS = 1_000 / 30;

/** A painted world in the graphics chip. */
interface RealmInChip {
  skin: Skin;
  stage: ReturnType<typeof createRealmStage>;
}

interface Engine {
  world?: World;
  frame?: number;
  /** The time before the next frame of a world where no piece moves. */
  pause?: ReturnType<typeof setTimeout>;
  last: number;
  pace: ReturnType<typeof createPace>;
  /** In seconds: what moves the air of a painted world. */
  time: number;
  now: Date;
  /** The person can see the block: if not, nothing draws it. */
  isSeen: boolean;
  isActive: boolean;
  /** The last frame was a motion too: the time between the two tells the speed of the chip. */
  wasMoving: boolean;
  /** A piece moved since the last call of `onRest`. */
  hasMoved: boolean;
  inset: number;
  page: Color;
  dragged: boolean;
  /** The phone asks for less motion. */
  calm: boolean;
  finger: Point;
  /** The place of the view on the screen. */
  origin: Point;
  pull: ReturnType<typeof createPull>;
  /** Two fingers are on the block: how far they are from each other, and the point between them in the view. */
  pinch: { apart: number; at: Point } | undefined;
  arrangement: number;
  skin: Skin;
  /** The view is on the screen: after that, its graphics context is gone. */
  isOpen: boolean;
  /** The skin whose picture is in the graphics chip. */
  painted: Skin;
  scheme: Palette['scheme'];
  chip?: {
    gl: ExpoWebGLRenderingContext;
    renderer: Renderer;
    stage: ReturnType<typeof createStage>;
    realm?: RealmInChip;
  };
  /** The block has the list of now, not the one that the person left. */
  synced: boolean;
  /** The list changed while the person could not see the block. */
  hasNews: boolean;
  timer?: ReturnType<typeof setTimeout>;
  onRest?: (world: World) => void;
}

/** The person sees the block as they left it, before the changes come. */
const REPLAY_MS = 700;
/** The time for a screen over the block to go away: what changed under it comes after. */
const RETURN_MS = 450;
/** A turned block goes back to the face where the most pieces wait for the person. */
const FACE_MS = 5_000;
/** The part of a painted world that goes into the color of the page, in points. */
const FOOT = 46;
/** What is behind the block before the pictures of a painted world are ready: the title over it is white. */
const EARLY_SKY = '#1B2547';

/** Draws a frame, and returns what the painted world must still finish. */
function paint(state: Engine, world: World, isStill: boolean): Rest {
  const { chip, painted, inset } = state;
  if (!chip) return undefined;
  const pixels = { width: chip.gl.drawingBufferWidth, height: chip.gl.drawingBufferHeight };
  let rest: Rest;
  if (painted !== 'plain') {
    rest = chip.realm?.stage.draw(world, {
      hour: hourOf(state.now),
      season: seasonOf(state.now),
      time: state.time,
      pixels,
      detail: isDevice ? state.pace.detail : SIMULATOR_DETAIL,
      inset,
      page: state.page,
      foot: FOOT / (world.screen.height + inset),
      isStill,
      isCalm: state.calm,
    });
  } else {
    chip.stage.draw(world, COLORS[state.skin === 'plain' ? state.scheme : 'dark'], pixels, inset);
  }
  // `getError` waits for the chip. Without it, a slow chip gets frames faster than it draws them, and the screen is late.
  chip.gl.getError();
  chip.gl.endFrameEXP();
  return rest;
}

/**
 * The block: one piece for each pull request. The finger turns it, and a tap opens the pull request. It
 * draws a frame only while something moves. A painted world always moves, except when the person cannot see it or asks
 * for less motion.
 */
export function BlockView({
  items,
  width,
  height,
  label,
  palette,
  onOpen,
  focus,
  onHold,
  arrangement,
  skin,
  saved,
  partial,
  onRest,
  now,
  inset,
  isSeen,
}: {
  /** Undefined: the list is not complete yet, and the block waits. */
  items: readonly Item[] | undefined;
  width: number;
  height: number;
  label: string;
  palette: Palette;
  /** A tap on a piece, or beside the block. */
  onOpen: (key: string | undefined) => void;
  /** The piece that the person opened: the camera goes to it. */
  focus: Focus | undefined;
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
  /** The sky of a painted world follows the hour and the season. */
  now: Date;
  /** The part at the top of the view that is behind the title, in points. The building is under it. */
  inset: number;
  /** The block is on the screen, and no other screen is over it. */
  isSeen: boolean;
}) {
  const [painted, setPainted] = useState<Skin>('plain');
  const [hasChip, setHasChip] = useState(false);
  const [behind, setBehind] = useState(0);
  const engine = useRef<Engine>({
    last: 0,
    pace: createPace(),
    wasMoving: false,
    time: 0,
    now,
    isSeen,
    isActive: true,
    hasMoved: false,
    inset,
    page: hex(palette.background),
    dragged: false,
    calm: false,
    finger: [0, 0],
    origin: [0, 0],
    pull: createPull(),
    pinch: undefined,
    arrangement: 0,
    skin,
    isOpen: true,
    painted: 'plain',
    scheme: palette.scheme,
    synced: false,
    hasNews: false,
  });
  useEffect(() => {
    engine.current.onRest = onRest;
  }, [onRest]);
  const [run] = useState(() => () => {
    const state = engine.current;
    if (state.frame !== undefined || !state.isOpen || !state.isActive) return;
    if (state.pause === undefined) state.last = performance.now();
    clearTimeout(state.pause);
    state.pause = undefined;
    const ask = () => {
      state.pause = undefined;
      state.frame = requestAnimationFrame(step);
    };
    const step = (at: number) => {
      const { world } = state;
      state.frame = undefined;
      if (!world) return;
      const passed = Math.max(0.001, (at - state.last) / 1000);
      state.last = at;
      const moves = stepWorld(world, Math.min(0.032, passed), state.calm, state.dragged) || state.dragged;
      if (!state.calm) state.time += Math.min(0.1, passed);
      if (moves && state.wasMoving) state.pace.note(passed * 1000);
      else state.pace.rest();
      state.wasMoving = moves;
      const rest = paint(state, world, !moves);
      setBehind(waitingBehind(world).length);
      state.hasMoved ||= moves;
      if (moves || rest === 'shapes' || (rest === 'effect' && !state.calm)) return ask();
      if (state.hasMoved && state.synced) {
        state.hasMoved = false;
        state.onRest?.(world);
      }
      if (isDevice && realmOf(state.painted) && state.isSeen && !state.calm)
        state.pause = setTimeout(ask, Math.max(0, REST_MS - (performance.now() - at) - 8));
    };
    ask();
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
    const change = AppState.addEventListener('change', (next) => {
      state.isActive = next !== 'background';
      if (state.isActive) run();
      else clearTimeout(state.pause);
      state.pause = undefined;
    });
    return () => {
      mounted = false;
      state.isOpen = false;
      read.remove();
      change.remove();
      clearTimeout(state.pause);
      state.pause = undefined;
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
      dressWorld(state.world, state.painted === 'plain' ? 'none' : 'garden');
      state.synced = !saved;
      wait = saved ? REPLAY_MS : 0;
    }
    const { world } = state;
    if (world.screen.width !== width || world.screen.height !== height) resizeWorld(world, screen);
    run();
    if (!items) return;
    if (!isSeen) {
      state.hasNews = true;
      return;
    }
    if (state.hasNews) wait = Math.max(wait, RETURN_MS);
    const sync = () => {
      state.hasNews = false;
      if (state.arrangement !== arrangement) arrangeWorld(world, items);
      else syncWorld(world, items, partial);
      state.arrangement = arrangement;
      state.synced = true;
      run();
    };
    if (wait === 0) return sync();
    const timer = setTimeout(sync, wait);
    return () => clearTimeout(timer);
  }, [items, width, height, arrangement, saved, partial, isSeen, run]);

  useEffect(() => {
    const state = engine.current;
    Object.assign(state, { scheme: palette.scheme, page: hex(palette.background), now, inset, isSeen });
    run();
  }, [palette, now, inset, isSeen, run]);

  const { key: focusKey, top: focusTop = 0, bottom: focusBottom = 0 } = focus ?? {};
  useEffect(() => {
    const { world } = engine.current;
    if (!world) return;
    focusWorld(world, focusKey === undefined ? undefined : { key: focusKey, top: focusTop, bottom: focusBottom });
    run();
  }, [focusKey, focusTop, focusBottom, run]);

  // The block keeps its look until the picture of the next skin is ready.
  useEffect(() => {
    const state = engine.current;
    state.skin = skin;
    if (!hasChip) return;
    let isCurrent = true;
    const isWanted = () => isCurrent && state.chip !== undefined && state.isOpen;
    const show = () => {
      if (skin === 'plain') setRealm(undefined);
      state.painted = skin;
      if (state.world) dressWorld(state.world, skin === 'plain' ? 'none' : 'garden');
      setPainted(skin);
      run();
    };
    /** A world takes more than 100 MB in the graphics chip: the older one must leave. */
    const setRealm = (next: RealmInChip | undefined) => {
      const { chip } = state;
      if (!chip) return;
      chip.realm?.stage.dispose();
      if (next) chip.realm = next;
      else delete chip.realm;
    };
    const load = async () => {
      const realm = realmOf(skin);
      if (realm && skin !== 'plain' && state.chip?.realm?.skin !== skin) {
        const pictures = await loadRealm(skin);
        if (!isWanted()) return;
        const stage = createRealmStage(state.chip!.gl, realm);
        try {
          stage.setPictures(pictures);
          // The shapes take longer than a frame. The block keeps its look, and it moves, until they are ready.
          while (isWanted() && state.world && !stage.prepare(state.world, seasonOf(state.now)))
            await new Promise((next) => requestAnimationFrame(next));
          if (isWanted()) setRealm({ skin, stage });
        } finally {
          // After the view closes, its graphics context and all that is in it are gone.
          if (state.isOpen && state.chip?.realm?.stage !== stage) stage.dispose();
        }
      }
      if (isWanted()) show();
    };
    // Without its picture, the block keeps the look that it has.
    load().catch(() => {});
    return () => {
      isCurrent = false;
    };
  }, [skin, hasChip, run]);

  const openChip = (gl: ExpoWebGLRenderingContext) => {
    const renderer = createRenderer(gl);
    engine.current.chip = { gl, renderer, stage: createStage(renderer) };
    setHasChip(true);
    run();
  };

  const start = ({ nativeEvent }: GestureResponderEvent) => {
    const state = engine.current;
    const { pageX, pageY, locationX, locationY, timestamp } = nativeEvent;
    state.finger = [pageX, pageY];
    state.origin = [pageX - locationX, pageY - locationY];
    state.pull.start(pageX, timestamp);
    // A finger stops a block that turns.
    if (state.world) state.world.spin = 0;
    clearTimeout(state.timer);
    onHold(true);
  };
  /** One more finger is on the block: two fingers are never a tap. */
  const addFinger = ({ nativeEvent: { touches } }: GestureResponderEvent) => {
    if (touches.length > 1) pinch(touches);
  };
  const pinch = (touches: GestureResponderEvent['nativeEvent']['touches']) => {
    const state = engine.current;
    const [a, b] = [touches[0]!, touches[1]!];
    const at: Point = [
      (a.pageX + b.pageX) / 2 - state.origin[0],
      (a.pageY + b.pageY) / 2 - state.origin[1] - state.inset,
    ];
    const next = { apart: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY), at };
    const { pinch: before, world } = state;
    state.pinch = next;
    state.dragged = true;
    if (!before || !world || before.apart < 1) return;
    zoomWorld(world, next.apart / before.apart, before.at, [at[0] - before.at[0], at[1] - before.at[1]]);
    run();
  };
  const move = ({ nativeEvent }: GestureResponderEvent) => {
    const state = engine.current;
    if (nativeEvent.touches.length > 1) return pinch(nativeEvent.touches);
    const finger: Point = [nativeEvent.pageX, nativeEvent.pageY];
    // The finger that stays after a pinch starts a new move: the block must not jump to it.
    if (state.pinch) {
      state.pinch = undefined;
      state.finger = finger;
      state.pull.start(finger[0], nativeEvent.timestamp);
      return;
    }
    state.pull.move(finger[0], nativeEvent.timestamp);
    const [dx, dy] = [finger[0] - state.finger[0], finger[1] - state.finger[1]];
    if (!state.world || (!state.dragged && Math.hypot(dx, dy) < TAP)) return;
    state.finger = finger;
    // The first move only starts the turn: the block must not jump by the length of a tap.
    if (state.dragged) turnWorld(state.world, dx, dy);
    state.dragged = true;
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
    const { world, inset: drawn, dragged: wasDragged, pinch: wasPinched, pull } = engine.current;
    engine.current.dragged = false;
    engine.current.pinch = undefined;
    onHold(false);
    if (world) endZoom(world);
    if (world && wasDragged && !wasPinched) spinWorld(world, pull.speed(nativeEvent.timestamp));
    run();
    faceLater();
    if (wasDragged) return;
    // The block is where the last frame drew it, also while the header changes its height.
    const key = world && pieceAt(targetsOf(world), [nativeEvent.locationX, nativeEvent.locationY - drawn]);
    // With a sheet over the block, this tap closes the sheet, and the whole block comes back with it.
    if (world && !key && !world.focus && world.zoom > 1) {
      resetZoom(world);
      return run();
    }
    onOpen(key || undefined);
  };
  const cancel = () => {
    engine.current.dragged = false;
    engine.current.pinch = undefined;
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
    <View style={[{ width, height: height + inset }, skin !== 'plain' && { backgroundColor: EARLY_SKY }]}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={{ width, height: height + inset }}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={start}
        onResponderStart={addFinger}
        onResponderMove={move}
        onResponderRelease={end}
        onResponderTerminate={cancel}
      >
        <GLView pointerEvents="none" style={StyleSheet.absoluteFill} msaaSamples={SAMPLES} onContextCreate={openChip} />
      </View>
      {behind > 0 && !focus ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Turn the block: ${behind} more behind`}
          onPress={showBehind}
          style={({ pressed }) => [
            styles.behind,
            painted !== 'plain' && styles.chip,
            { top: inset },
            pressed && styles.pressed,
          ]}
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
