import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { ListView } from '../pulls/list';
import { CiRow, Ghost, PullsFrame } from '../pulls/pulls-frame';
import { PullRow } from '../pulls/pull-row';
import { usePullsContext } from '../pulls/pulls-context';
import { triage } from '../pulls/triage';
import { reportKey, routeOf } from '../pulls/view';
import { Icon } from '../ui/icon';
import type { IconName } from '../ui/icons';
import { Card, Label } from '../ui/kit';
import { dateOf } from '../day/day';
import { useNow } from '../ui/use-now';
import { PALETTES } from '../ui/theme';
import { usePalette } from '../ui/use-palette';
import { BlockView, PIECE_COLORS } from './block-view';
import { keptMerges, mergedOn } from './merged';
import { useAway } from './use-away';
import { useMemory } from './use-memory';
import { useMerged } from './use-merged';
import { useSkin } from './use-skin';
import type { Skin } from './skins';
import { itemsOf } from './world';

const FEW_ROWS = 3;
const SKIN_NAMES: Record<Skin, string> = {
  plain: 'Cubes',
  haunted: 'Haunted',
  medieval: 'Medieval',
  japan: 'Japan',
  cyberpunk: 'Cyberpunk',
};
const pieces = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;

/** The home of the app: the block of all the pull requests, then the ones that wait for the person. */
export function BlockHome() {
  return <PullsFrame>{(view) => <Block view={view} />}</PullsFrame>;
}

function Block({ view }: { view: Extract<ListView, { at: Date }> }) {
  const palette = usePalette();
  const router = useRouter();
  const window = useWindowDimensions();
  const { pulls, refresh } = usePullsContext();
  const now = useNow();
  const [held, setHeld] = useState(false);
  const [showsDrafts, setShowsDrafts] = useState(true);
  const { reports } = view;
  const [arrangement, setArrangement] = useState(0);
  // The date is enough for the merges: each tick of `now` must not make a new list.
  const today = dateOf(now);
  const { skin, next: nextSkin } = useSkin();
  const memory = useMemory();
  const { merges, ready, complete } = useMerged(reports, today, memory.saved?.pieces);
  const hasList = memory.loaded && ready;
  const open = useMemo(() => itemsOf(reports), [reports]);
  const all = useMemo(
    () => [...keptMerges(merges, open.length, new Date(`${today}T12:00:00`)), ...open],
    [merges, open, today],
  );
  const items = useMemo(
    () => (showsDrafts ? all : all.map((item) => (item.kind === 'draft' ? { ...item, ghost: true } : item))),
    [all, showsDrafts],
  );
  const away = useAway(hasList ? all : undefined, memory.saved, now);

  const { needs, ready: mergeable } = triage(reports, now);
  const waiting = [
    ...needs.map((report) => ({ report, group: 'needs' as const })),
    ...mergeable.map((report) => ({ report, group: 'ready' as const })),
  ];
  const moving = all.filter(({ kind }) => kind === 'progress').length;
  const drafts = all.filter(({ kind }) => kind === 'draft').length;

  let headline = 'All is well';
  if (needs.length > 0) headline = pieces(needs.length, 'piece needs you', 'pieces need you');
  else if (mergeable.length > 0) headline = pieces(mergeable.length, 'piece to merge', 'pieces to merge');
  if (all.length === 0) headline = 'No pull request';
  const facts: { icon: IconName; color: string; text: string }[] = [
    { icon: 'check', color: palette.tones.green, text: `${mergeable.length} ready` },
    { icon: 'reviewing', color: palette.tones.blue, text: `${moving} in progress` },
    { icon: 'merged', color: palette.tones.magenta, text: `${mergedOn(merges, today)} merged today` },
  ];

  const show = (report: PullRequestReport) =>
    router.push({ pathname: '/pull/[owner]/[repo]/[number]', params: routeOf(report) });
  const openKey = (key: string) => {
    const report = reports.find((item) => reportKey(item) === key);
    if (report) return show(report);
    // The relay has no more details of a pull request that left its list: its day has the most.
    const merge = merges.get(key);
    if (merge) router.push({ pathname: '/day/[date]', params: { date: dateOf(new Date(merge.mergedAt)) } });
  };
  // The sky of a skin is dark in both schemes.
  const on = skin === 'plain' ? palette : PALETTES.dark;
  const chip = skin !== 'plain' && styles.chip;
  const height = Math.max(240, Math.min(420, Math.round(window.height * 0.46)));

  return (
    <ScrollView
      style={styles.grow}
      scrollEnabled={!held}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={pulls.refreshing} onRefresh={refresh} tintColor={palette.muted} />}
    >
      <View style={styles.head}>
        <Label weight={700} size={28} color={palette.text} style={styles.headline}>
          {headline}
        </Label>
        {away ? (
          <View accessibilityRole="alert" style={styles.fact}>
            <Icon name="clock" size={14} color={palette.accent} strokeWidth={2.4} />
            <Label weight={600} size={14} color={palette.accentText}>
              {`Since your last visit: ${away}`}
            </Label>
          </View>
        ) : (
          <View style={styles.facts}>
            {facts.map(({ icon, color, text }) => (
              <View key={icon} style={styles.fact}>
                <Icon name={icon} size={14} color={color} strokeWidth={2.4} />
                <Label size={14} color={palette.muted}>
                  {text}
                </Label>
              </View>
            ))}
          </View>
        )}
      </View>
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
            onHold={setHeld}
            arrangement={arrangement}
            skin={skin}
            label={`A block of ${pieces(items.filter(({ ghost }) => !ghost).length, 'piece', 'pieces')}, one for each pull request. ${waiting.length} stick out. The List tab has each of them.`}
          />
        ) : (
          <View style={{ height }} />
        )}
        <View style={styles.tools}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Arrange the block again"
            onPress={() => setArrangement(arrangement + 1)}
            style={({ pressed }) => [styles.tool, chip, pressed && styles.pressed]}
          >
            <Icon name="shuffle" size={18} color={on.muted} strokeWidth={2} />
            <Label weight={600} size={13} color={on.text2}>
              Arrange
            </Label>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Style of the block: ${SKIN_NAMES[skin]}`}
            accessibilityHint="Shows the next style"
            onPress={nextSkin}
            style={({ pressed }) => [styles.tool, chip, pressed && styles.pressed]}
          >
            <Icon name="brush" size={18} color={on.muted} strokeWidth={2} />
            <Label weight={600} size={13} color={on.text2}>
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
            <Label weight={600} size={13} color={showsDrafts ? on.text2 : on.muted}>
              {pieces(drafts, 'draft', 'drafts')}
            </Label>
            <Icon name={showsDrafts ? 'eye' : 'eyeOff'} size={17} color={on.muted} strokeWidth={2} />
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
    </ScrollView>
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
  tools: { position: 'absolute', left: 12, bottom: 0, flexDirection: 'row', gap: 6 },
  tool: { height: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 11, height: 11, borderRadius: 3 },
  rows: { paddingHorizontal: 16 },
  calm: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  more: { height: 44, alignItems: 'center', justifyContent: 'center' },
});
