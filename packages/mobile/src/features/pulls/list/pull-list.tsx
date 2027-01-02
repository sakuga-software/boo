import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Icon } from '@/ui/icon';
import { Card, GroupTitle, Label } from '@/ui/kit';
import { useNow } from '@/ui/use-now';
import { usePalette } from '@/ui/use-palette';
import type { ListView } from './list';
import { useRepoFilter } from '../filter/filter-context';
import { usePullsContext } from '../state/pulls-context';
import { CiRow } from '../jobs/ci-row';
import { PullsFrame } from './pulls-frame';
import { Ghost } from '@/ui/ghost';
import { PullRow } from './pull-row';
import { PieceShelf } from '../piece/piece-shelf';
import { mergedPiece } from '../piece/piece-view';
import { triage, type Group } from './triage';
import { dateOf } from '@/features/day/day';
import { useDay } from '@/features/day/use-day';
import { reportKey, routeOf } from '../view';

/** The sections of the list. A draft is apart, as its grey piece in the block. */
type Section = 'needs' | 'ready' | 'moving' | 'drafts';
const TITLES: Record<Section, string> = {
  needs: 'Needs you',
  ready: 'Ready to merge',
  moving: 'In progress',
  drafts: 'Drafts',
};
const TILES = { needs: 'Needs you', ready: 'Ready', moving: 'In progress' } as const;
const GROUPS: Record<Section, Group> = { needs: 'needs', ready: 'ready', moving: 'reviewing', drafts: 'reviewing' };
const SHELF = { size: 24, max: 5 };

/** The pull requests that the relay follows for the user, in three groups. Pull it down to read it again. */
export function PullList() {
  return <PullsFrame>{(view) => <Groups view={view} />}</PullsFrame>;
}

function Groups({ view }: { view: Extract<ListView, { at: Date }> }) {
  const palette = usePalette();
  const router = useRouter();
  const { pulls, refresh } = usePullsContext();
  const now = useNow();
  // Three tiles side by side have no room for the words of a large text.
  const wraps = useWindowDimensions().fontScale > 1.3;
  const scroll = useRef<ScrollView>(null);
  const [offsets, setOffsets] = useState<Partial<Record<Section, number>>>({});

  const open = (report: PullRequestReport) =>
    router.push({ pathname: '/pull/[owner]/[repo]/[number]', params: routeOf(report) });
  const merge = (report: PullRequestReport) =>
    router.push({ pathname: '/merge/[owner]/[repo]/[number]', params: routeOf(report) });

  const { shows } = useRepoFilter();
  const reports = view.reports.filter(({ repo }) => shows(repo));
  const groups = triage(reports, now);
  const rows: Record<Section, readonly PullRequestReport[]> = {
    needs: groups.needs,
    ready: groups.ready,
    moving: groups.reviewing.filter(({ isDraft }) => !isDraft),
    drafts: groups.reviewing.filter(({ isDraft }) => isDraft),
  };
  const colorOf = (group: Section, color: string) => (rows[group].length > 0 ? color : palette.muted);
  const countColor: Record<Section, string> = {
    needs: colorOf('needs', palette.tones.red),
    ready: colorOf('ready', palette.tones.green),
    moving: colorOf('moving', palette.tones.blue),
    drafts: palette.muted,
  };
  // The list of the relay loses a merge after some minutes. Its history keeps it, as for the block.
  const day = useDay(dateOf(now), view.at.getTime());
  const merges = day.status === 'ready' ? day.work.merged.filter(({ repo }) => shows(repo)) : undefined;
  const merged = merges?.length ?? groups.mergedToday;
  const section = (group: Section) => (
    <View
      key={group}
      style={styles.section}
      onLayout={({ nativeEvent }) => {
        const y = nativeEvent.layout.y;
        setOffsets((before) => (before[group] === y ? before : { ...before, [group]: y }));
      }}
    >
      <GroupTitle
        palette={palette}
        title={TITLES[group]}
        count={String(rows[group].length)}
        countColor={countColor[group]}
      />
      {group === 'needs' && rows.needs.length === 0 ? (
        <Card palette={palette} style={styles.clear}>
          <Ghost palette={palette} size={28} resting />
          <View style={styles.text}>
            <Label weight={600} size={15} color={palette.text}>
              Nothing needs you
            </Label>
            <Label size={13} color={palette.muted}>
              Agents and reviewers have the rest.
            </Label>
          </View>
        </Card>
      ) : (
        <Card palette={palette}>
          {rows[group].map((report, index) => (
            <PullRow
              key={reportKey(report)}
              report={report}
              group={GROUPS[group]}
              index={index}
              palette={palette}
              at={view.at}
              now={now}
              onPress={() => open(report)}
              onMerge={() => merge(report)}
            />
          ))}
        </Card>
      )}
    </View>
  );

  return (
    <>
      <View style={styles.tiles} accessibilityLabel="Jump to a group">
        {(['needs', 'ready', 'moving'] as const).map((group) => (
          <Pressable
            key={group}
            accessibilityRole="button"
            accessibilityLabel={`${rows[group].length} ${TILES[group]}`}
            onPress={() => scroll.current?.scrollTo({ y: offsets[group] ?? 0, animated: true })}
            style={({ pressed }) => [
              styles.tile,
              wraps && styles.wide,
              { backgroundColor: palette.surface, boxShadow: palette.cardShadow },
              pressed && styles.pressed,
            ]}
          >
            <Label weight={700} size={19} color={countColor[group]}>
              {String(rows[group].length)}
            </Label>
            <Label weight={500} size={13} color={palette.text2} style={styles.shrink}>
              {TILES[group]}
            </Label>
          </Pressable>
        ))}
      </View>
      <CiRow reports={reports} palette={palette} />
      <ScrollView
        ref={scroll}
        style={styles.grow}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={pulls.refreshing} onRefresh={refresh} tintColor={palette.muted} />}
      >
        {section('needs')}
        {(['ready', 'moving', 'drafts'] as const).map((group) => (rows[group].length > 0 ? section(group) : null))}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/day/today')}
          style={({ pressed }) => [
            styles.merged,
            { backgroundColor: palette.surface, boxShadow: palette.cardShadow },
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.mergedIcon}>
            <Icon name="merged" size={14} color={palette.tones.magenta} />
          </View>
          <Label size={14} color={palette.text2} style={styles.mergedWords}>
            {merged === 0 ? 'No merge today' : `${merged} merged today`}
          </Label>
          {merges ? (
            <PieceShelf
              pieces={merges.map((pull) => ({ key: reportKey(pull), ...mergedPiece(pull) }))}
              {...SHELF}
              palette={palette}
            />
          ) : null}
          <Icon name="chevronRight" size={14} color={palette.muted} />
        </Pressable>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 16, paddingBottom: 12 },
  wide: { flex: 0, flexGrow: 1, flexBasis: 'auto' },
  tile: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  content: { paddingHorizontal: 16, paddingBottom: 20, gap: 16 },
  section: { gap: 6 },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  text: { flex: 1, minWidth: 0, gap: 1 },
  merged: {
    minHeight: 44,
    borderRadius: 14,
    paddingLeft: 12,
    paddingRight: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mergedWords: { flexGrow: 1, flexShrink: 0 },
  mergedIcon: { width: 26, alignItems: 'center' },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
});
