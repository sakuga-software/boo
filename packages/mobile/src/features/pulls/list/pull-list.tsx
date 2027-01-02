import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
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
import { triage, type Group } from './triage';
import { reportKey, routeOf } from '../view';

const TITLES: Record<Group, string> = { needs: 'Needs you', ready: 'Ready to merge', reviewing: 'Reviewing' };
const TILES: Record<Group, string> = { needs: 'Needs you', ready: 'Ready', reviewing: 'Reviewing' };

/** The pull requests that the relay follows for the user, in three groups. Pull it down to read it again. */
export function PullList() {
  return <PullsFrame>{(view) => <Groups view={view} />}</PullsFrame>;
}

function Groups({ view }: { view: Extract<ListView, { at: Date }> }) {
  const palette = usePalette();
  const router = useRouter();
  const { pulls, refresh } = usePullsContext();
  const now = useNow();
  const scroll = useRef<ScrollView>(null);
  const [offsets, setOffsets] = useState<Partial<Record<Group, number>>>({});

  const open = (report: PullRequestReport) =>
    router.push({ pathname: '/pull/[owner]/[repo]/[number]', params: routeOf(report) });
  const merge = (report: PullRequestReport) =>
    router.push({ pathname: '/merge/[owner]/[repo]/[number]', params: routeOf(report) });

  const { shows } = useRepoFilter();
  const reports = view.reports.filter(({ repo }) => shows(repo));
  const groups = triage(reports, now);
  const counts: Record<Group, number> = {
    needs: groups.needs.length,
    ready: groups.ready.length,
    reviewing: groups.reviewing.length,
  };
  const countColor: Record<Group, string> = {
    needs: counts.needs > 0 ? palette.tones.red : palette.muted,
    ready: palette.tones.green,
    reviewing: palette.tones.cyan,
  };
  const section = (group: Group) => (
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
        count={String(counts[group])}
        countColor={countColor[group]}
      />
      {group === 'needs' && counts.needs === 0 ? (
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
          {groups[group].map((report, index) => (
            <PullRow
              key={reportKey(report)}
              report={report}
              group={group}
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
        {(['needs', 'ready', 'reviewing'] as const).map((group) => (
          <Pressable
            key={group}
            accessibilityRole="button"
            accessibilityLabel={`${counts[group]} ${TILES[group]}`}
            onPress={() => scroll.current?.scrollTo({ y: offsets[group] ?? 0, animated: true })}
            style={({ pressed }) => [
              styles.tile,
              { backgroundColor: palette.surface, boxShadow: palette.cardShadow },
              pressed && styles.pressed,
            ]}
          >
            <Label weight={700} size={19} color={countColor[group]}>
              {String(counts[group])}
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
        {counts.ready > 0 ? section('ready') : null}
        {counts.reviewing > 0 ? section('reviewing') : null}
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
          <Label size={14} color={palette.text2} style={styles.grow}>
            {groups.mergedToday === 0 ? 'No merge today' : `${groups.mergedToday} merged today`}
          </Label>
          <Icon name="chevronRight" size={14} color={palette.muted} />
        </Pressable>
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 8,
    minHeight: 44,
  },
  brand: { letterSpacing: -0.44 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bell: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  banner: { paddingHorizontal: 16, paddingBottom: 10 },
  tiles: { flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingBottom: 12 },
  tile: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ci: {
    minHeight: 44,
    marginHorizontal: 16,
    marginBottom: 12,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ciCounts: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 12 },
  ciCount: { flexDirection: 'row', alignItems: 'center', gap: 4 },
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
  mergedIcon: { width: 26, alignItems: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  centered: { textAlign: 'center' },
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
  toast: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    paddingVertical: 6,
    paddingLeft: 14,
    paddingRight: 6,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    boxShadow: '0 10px 30px rgba(10,6,20,0.28)',
  },
  toastLink: { height: 36, paddingHorizontal: 12, justifyContent: 'center' },
});
