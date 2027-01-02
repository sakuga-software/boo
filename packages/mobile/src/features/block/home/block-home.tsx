import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  RefreshControl,
  type ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ListView } from '@/features/pulls/list/list';
import { CiRow } from '@/features/pulls/jobs/ci-row';
import { PullsFrame } from '@/features/pulls/list/pulls-frame';
import { Ghost } from '@/ui/ghost';
import { PullRow } from '@/features/pulls/list/pull-row';
import { repoOfKey } from '@/features/pulls/filter/filter';
import { useRepoFilter } from '@/features/pulls/filter/filter-context';
import { usePullsContext } from '@/features/pulls/state/pulls-context';
import { SHEET_HEIGHT } from '@/features/pulls/detail/sheet';
import { triage } from '@/features/pulls/list/triage';
import { reportKey, routeOf } from '@/features/pulls/view';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Card, Label } from '@/ui/kit';
import { dateOf } from '@/features/day/day';
import { useNow } from '@/ui/use-now';
import { PALETTES } from '@/ui/theme';
import { usePalette } from '@/ui/use-palette';
import { BlockView, PIECE_COLORS } from './block-view';
import { keptMerges, mergedOn } from './merged';
import { realmOf } from '../realm/files';
import { useAway } from './use-away';
import { useMemory } from './use-memory';
import { useMerged } from './use-merged';
import { useOpened } from './use-opened';
import { useSkin } from './use-skin';
import type { Skin } from '../skins';
import { itemsOf, type Item } from '../world/world';

const FEW_ROWS = 3;
const SKIN_NAMES: Record<Skin, string> = {
  plain: 'Cubes',
  haunted: 'Haunted',
  medieval: 'Medieval',
  japan: 'Japan',
  cyberpunk: 'Cyberpunk',
};
/** The color of the words on a button of paper. */
const PAPER_INK = '#2A1A12';
/** The height of the two lines of the title. */
const TITLE = 62;

/** The piece of a hidden repository: it keeps its place, but it does not stick out, and the block does not turn to it. */
function outOfFilter({ glyph: _, ...item }: Item): Item {
  return { ...item, ghost: true, kind: item.kind === 'needs' || item.kind === 'ready' ? 'progress' : item.kind };
}

const pieces = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;

/** The home of the app: the block of all the pull requests, then the ones that wait for the person. */
export function BlockHome() {
  const { skin, next } = useSkin();
  const [isAway, setIsAway] = useState(false);
  const opened = useOpened();
  let sky: 'page' | 'behind' | 'away' = 'page';
  if (realmOf(skin)) sky = isAway ? 'away' : 'behind';
  return (
    <PullsFrame sky={sky} hidesHeader={opened.key !== undefined}>
      {(view, top) => (
        <>
          {sky === 'behind' && opened.isSeen ? <StatusBar style="light" /> : null}
          <Block
            view={view}
            top={top}
            skin={skin}
            onSkin={next}
            opened={opened.key}
            isSeen={opened.isSeen && !isAway}
            onAway={setIsAway}
          />
        </>
      )}
    </PullsFrame>
  );
}

function Block({
  view,
  top,
  skin,
  onSkin,
  opened,
  isSeen,
  onAway,
}: {
  view: Extract<ListView, { at: Date }>;
  /** The height of the header that is over the sky. */
  top: number;
  skin: Skin;
  onSkin: () => void;
  /** The pull request in the sheet: the block shows its piece. */
  opened: string | undefined;
  isSeen: boolean;
  /** The person scrolled the block away, or came back to it. */
  onAway: (isAway: boolean) => void;
}) {
  const palette = usePalette();
  const router = useRouter();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { pulls, refresh } = usePullsContext();
  const now = useNow();
  const [held, setHeld] = useState(false);
  const scroll = useRef<ScrollView>(null);
  const [scrolled] = useState(() => new Animated.Value(0));
  // The title goes away before it is under the header.
  const titleOpacity = scrolled.interpolate({ inputRange: [0, 40], outputRange: [1, 0], extrapolate: 'clamp' });
  const [showsDrafts, setShowsDrafts] = useState(true);
  const { shows } = useRepoFilter();
  const reports = useMemo(() => view.reports.filter(({ repo }) => shows(repo)), [view.reports, shows]);
  const [arrangement, setArrangement] = useState(0);
  // The date is enough for the merges: each tick of `now` must not make a new list.
  const today = dateOf(now);
  const memory = useMemory();
  const { merges, ready, complete } = useMerged(view.reports, today, memory.saved?.pieces);
  const hasList = memory.loaded && ready;
  const open = useMemo(() => itemsOf(view.reports), [view.reports]);
  const all = useMemo(
    () => [...keptMerges(merges, open.length, new Date(`${today}T12:00:00`)), ...open],
    [merges, open, today],
  );
  const isShown = useCallback((key: string) => shows(repoOfKey(key)), [shows]);
  // A link can open a pull request of a hidden repository: its piece shows as long as it is open.
  const guest = opened && !isShown(opened) ? opened : undefined;
  const items = useMemo(
    () =>
      all.map((item) => {
        if (!isShown(item.key) && item.key !== guest) return outOfFilter(item);
        return item.kind === 'draft' && !showsDrafts ? { ...item, ghost: true } : item;
      }),
    [all, showsDrafts, isShown, guest],
  );
  const shown = useMemo(() => all.filter(({ key }) => isShown(key)), [all, isShown]);
  const away = useAway(hasList ? shown : undefined, memory.saved, now);

  const { needs, ready: mergeable } = triage(reports, now);
  const waiting = [
    ...needs.map((report) => ({ report, group: 'needs' as const })),
    ...mergeable.map((report) => ({ report, group: 'ready' as const })),
  ];
  const moving = shown.filter(({ kind }) => kind === 'progress').length;
  const drafts = shown.filter(({ kind }) => kind === 'draft').length;

  let headline = 'All is well';
  if (needs.length > 0) headline = pieces(needs.length, 'piece needs you', 'pieces need you');
  else if (mergeable.length > 0) headline = pieces(mergeable.length, 'piece to merge', 'pieces to merge');
  if (shown.length === 0) headline = 'No pull request';
  const hasSky = realmOf(skin) !== undefined;
  const title = hasSky ? PALETTES.dark : palette;
  const shadow = hasSky && styles.onSky;
  const facts: { icon: IconName; color: string; text: string }[] = [
    { icon: 'check', color: title.tones.green, text: `${mergeable.length} ready` },
    { icon: 'reviewing', color: title.tones.blue, text: `${moving} in progress` },
    {
      icon: 'merged',
      color: title.tones.magenta,
      text: `${mergedOn(new Map([...merges].filter(([key]) => isShown(key))), today)} merged today`,
    },
  ];

  const show = (report: PullRequestReport) => {
    scroll.current?.scrollTo({ y: 0 });
    // The sheet stays open when the person goes from one piece to another.
    if (opened) router.setParams(routeOf(report));
    else router.push({ pathname: '/pull/[owner]/[repo]/[number]', params: routeOf(report) });
  };
  const openKey = (key: string | undefined) => {
    if (!key) {
      if (opened && router.canGoBack()) router.back();
      return;
    }
    const report = view.reports.find((item) => reportKey(item) === key);
    if (report) return show(report);
    // The relay has no more details of a pull request that left its list: its day has the most.
    const merge = merges.get(key);
    if (merge) router.push({ pathname: '/day/[date]', params: { date: dateOf(new Date(merge.mergedAt)) } });
  };
  // The sky of a skin is dark in both schemes.
  const on = skin === 'plain' ? palette : PALETTES.dark;
  const chip = skin !== 'plain' && [styles.chip, hasSky && styles.paper];
  const ink = hasSky ? PAPER_INK : undefined;
  const height = Math.round(Math.max(280, Math.min(500, window.height * 0.52)));
  const inset = top + TITLE;
  // The piece is between the top of the screen and the sheet.
  const focus = opened
    ? { key: opened, top: insets.top - inset, bottom: window.height * (1 - SHEET_HEIGHT) - inset }
    : undefined;
  const end = inset + height - top;
  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrolled } } }], {
    useNativeDriver: true,
    listener: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => onAway(nativeEvent.contentOffset.y > end),
  });

  return (
    <Animated.ScrollView
      ref={scroll}
      style={styles.grow}
      scrollEnabled={!held}
      scrollEventThrottle={16}
      onScroll={onScroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={pulls.refreshing}
          onRefresh={refresh}
          tintColor={title.muted}
          progressViewOffset={top}
        />
      }
    >
      <Animated.View
        pointerEvents="none"
        // Do not give a number to `opacity`: iOS ignores it after a scroll, and the title loses the next scrolls.
        style={[styles.head, styles.over, { top, opacity: titleOpacity, display: opened ? 'none' : 'flex' }]}
      >
        <Label weight={700} size={28} color={title.text} style={[styles.headline, shadow]}>
          {headline}
        </Label>
        {away ? (
          <View accessibilityRole="alert" style={styles.fact}>
            <Icon name="clock" size={14} color={title.accent} strokeWidth={2.4} />
            <Label weight={600} size={14} color={title.accentText} style={shadow}>
              {`Since your last visit: ${away}`}
            </Label>
          </View>
        ) : (
          <View style={styles.facts}>
            {facts.map(({ icon, color, text }) => (
              <View key={icon} style={styles.fact}>
                <Icon name={icon} size={14} color={color} strokeWidth={2.4} />
                <Label size={14} color={hasSky ? title.text : palette.muted} style={shadow}>
                  {text}
                </Label>
              </View>
            ))}
          </View>
        )}
      </Animated.View>
      <View>
        {memory.loaded ? (
          <BlockView
            items={hasList ? items : undefined}
            saved={memory.saved}
            partial={!complete}
            onRest={memory.keep}
            width={window.width}
            height={height}
            palette={palette}
            onOpen={openKey}
            focus={focus}
            onHold={setHeld}
            arrangement={arrangement}
            skin={skin}
            now={now}
            inset={inset}
            isSeen={isSeen}
            label={`A block of ${pieces(items.filter(({ ghost }) => !ghost).length, 'piece', 'pieces')}, one for each pull request. ${waiting.length} stick out. The List tab has each of them.`}
          />
        ) : (
          <View style={{ height: height + inset }} />
        )}
        <View style={styles.tools}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Arrange the block again"
            onPress={() => setArrangement(arrangement + 1)}
            style={({ pressed }) => [styles.tool, chip, pressed && styles.pressed]}
          >
            <Icon name="shuffle" size={18} color={ink ?? on.muted} strokeWidth={2} />
            <Label weight={600} size={13} color={ink ?? on.text2}>
              Arrange
            </Label>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Style of the block: ${SKIN_NAMES[skin]}`}
            accessibilityHint="Shows the next style"
            onPress={onSkin}
            style={({ pressed }) => [styles.tool, chip, pressed && styles.pressed]}
          >
            <Icon name="brush" size={18} color={ink ?? on.muted} strokeWidth={2} />
            <Label weight={600} size={13} color={ink ?? on.text2}>
              {SKIN_NAMES[skin]}
            </Label>
          </Pressable>
        </View>
        {drafts > 0 ? (
          <Pressable
            accessibilityRole="switch"
            accessibilityState={{ checked: showsDrafts }}
            accessibilityLabel={`Show ${pieces(drafts, 'draft', 'drafts')}`}
            onPress={() => setShowsDrafts(!showsDrafts)}
            style={({ pressed }) => [styles.drafts, chip, pressed && styles.pressed]}
          >
            <View style={[styles.swatch, { backgroundColor: PIECE_COLORS[on.scheme].draft }]} />
            <Label weight={600} size={13} color={ink ?? (showsDrafts ? on.text2 : on.muted)}>
              {pieces(drafts, 'draft', 'drafts')}
            </Label>
            <Icon name={showsDrafts ? 'eye' : 'eyeOff'} size={17} color={ink ?? on.muted} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>
      <CiRow reports={reports} palette={palette} />
      <View style={styles.rows}>
        {waiting.length > 0 ? (
          <Card palette={palette}>
            {waiting.slice(0, FEW_ROWS).map(({ report, group }, index) => (
              <PullRow
                key={reportKey(report)}
                report={report}
                group={group}
                index={index}
                palette={palette}
                at={view.at}
                now={now}
                onPress={() => show(report)}
                onMerge={() => router.push({ pathname: '/merge/[owner]/[repo]/[number]', params: routeOf(report) })}
              />
            ))}
          </Card>
        ) : (
          <Card palette={palette} style={styles.calm}>
            <Ghost palette={palette} size={28} resting />
            <View style={styles.grow}>
              <Label weight={600} size={15} color={palette.text}>
                Nothing needs you
              </Label>
              <Label size={13} color={palette.muted}>
                Agents and reviewers have the rest.
              </Label>
            </View>
          </Card>
        )}
        {waiting.length > FEW_ROWS ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/list')}
            style={({ pressed }) => [styles.more, pressed && styles.pressed]}
          >
            <Label weight={600} size={14} color={palette.accentText}>
              {`See ${waiting.length - FEW_ROWS} more`}
            </Label>
          </Pressable>
        ) : null}
      </View>
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  content: { paddingBottom: 20 },
  head: { paddingHorizontal: 20, gap: 2 },
  headline: { letterSpacing: -0.5, lineHeight: 34 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  drafts: {
    position: 'absolute',
    right: 12,
    bottom: 0,
    height: 44,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    height: 36,
    marginBottom: 6,
    borderRadius: 18,
    paddingHorizontal: 12,
    backgroundColor: 'rgba(15,13,20,0.62)',
  },
  // A button must stand out on any hour of the sky.
  paper: {
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFF3DA',
    boxShadow: '0 2px 0 #C9A876, 0 8px 20px rgba(8,6,20,0.5)',
  },
  over: { position: 'absolute', left: 0, right: 0, zIndex: 1 },
  onSky: { textShadowColor: 'rgba(10,8,24,0.65)', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } },
  tools: { position: 'absolute', left: 12, bottom: 0, flexDirection: 'row', gap: 6 },
  tool: { height: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 11, height: 11, borderRadius: 3 },
  rows: { paddingHorizontal: 16 },
  calm: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  more: { height: 44, alignItems: 'center', justifyContent: 'center' },
});
