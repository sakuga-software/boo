import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useActivity } from './activity-context';
import { dateOf, todaySummary } from '@/features/day/day';
import { useDay } from '@/features/day/use-day';
import { useRepoFilter } from '@/features/pulls/filter/filter-context';
import { FilterButton, FilterPill } from '@/features/pulls/filter/filter-control';
import { listView } from '@/features/pulls/list/list';
import { usePullsContext } from '@/features/pulls/state/pulls-context';
import { groupByDay, isUnread, type ActivityEvent } from './events';
import { accountAvatar } from '@/ui/avatars';
import { Icon } from '@/ui/icon';
import { AvatarBadge, Card, divider, GroupTitle, Label, Pill, Segmented, Well } from '@/ui/kit';
import type { Palette } from '@/ui/theme';
import { formatTime } from '@/ui/time';
import { useNow } from '@/ui/use-now';
import { usePalette } from '@/ui/use-palette';

const routeOf = (event: ActivityEvent) => {
  const [repo, number] = event.key.split('#');
  const [owner, name] = repo!.split('/');
  return { owner: owner!, repo: name!, number: number! };
};

function EventRow({
  event,
  unread,
  index,
  palette,
  onOpen,
  onMerge,
}: {
  event: ActivityEvent;
  unread: boolean;
  index: number;
  palette: Palette;
  onOpen: () => void;
  onMerge: () => void;
}) {
  const color = palette.tones[event.tone];
  return (
    <View style={[styles.row, divider(palette, index)]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${event.what}, ${event.name}, ${event.title}, ${formatTime(new Date(event.at))}${unread ? ', unread' : ''}`}
        onPress={onOpen}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        {event.actor ? (
          <AvatarBadge
            palette={palette}
            avatar={accountAvatar(event.actor, palette.scheme)}
            size={30}
            badge={{ icon: event.icon, color }}
          />
        ) : (
          <Well palette={palette} icon={event.icon} color={color} />
        )}
        <View style={styles.text}>
          <Label weight={unread ? 700 : 500} size={14} color={palette.text}>
            {event.what}
          </Label>
          <Label size={13} color={palette.muted}>
            {`${event.name} · ${event.title}`}
          </Label>
        </View>
        <View style={styles.side}>
          <Label size={12} color={palette.muted}>
            {formatTime(new Date(event.at))}
          </Label>
          <View style={[styles.dot, { backgroundColor: unread ? palette.accent : 'transparent' }]} />
        </View>
      </Pressable>
      {event.canMerge ? (
        <Pill
          label="Merge"
          accessibilityLabel={`Merge ${event.name}`}
          onPress={onMerge}
          bg={palette.greenPill}
          fg={palette.greenText}
        />
      ) : null}
    </View>
  );
}

/** The width of a figure and its word. It follows the text, so the figures go on more lines. */
const FIGURE_WIDTH = 64;

/** BOO-35: the day at the top of the activity. A tap opens the day screen. */
function TodayCard({ palette, now, onPress }: { palette: Palette; now: Date; onPress: () => void }) {
  const { pulls } = usePullsContext();
  const { fontScale } = useWindowDimensions();
  // The day has the work of every repository, as its screen.
  const isFiltered = useRepoFilter().choice.length > 0;
  const view = listView(pulls);
  // The day is read again when the list changes, and every 5 minutes for the merges outside the list.
  const day = useDay(dateOf(now), `${'at' in view ? view.at.getTime() : ''} ${Math.floor(now.getTime() / 300_000)}`);
  const summary = todaySummary(
    'reports' in view ? view.reports : [],
    day.status === 'ready' ? day.work : undefined,
    now,
  );
  const figures = [
    { value: summary.merged === undefined ? '–' : String(summary.merged), label: 'merged' },
    { value: String(summary.needs), label: 'need you', color: summary.needs > 0 ? palette.tones.red : undefined },
    { value: String(summary.ready), label: 'ready' },
    { value: summary.median ?? '–', label: 'median merge' },
  ];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Today: ${figures.map(({ value, label }) => `${value} ${label}`).join(', ')}. Open the day.`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.today,
        { backgroundColor: palette.surface, boxShadow: palette.cardShadow },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.todayHead}>
        <Label weight={700} size={15} color={palette.text} style={styles.grow}>
          {isFiltered ? 'Today · every repository' : 'Today'}
        </Label>
        <Icon name="chevronRight" size={14} color={palette.muted} />
      </View>
      <View style={styles.figures}>
        {figures.map(({ value, label, color }) => (
          <View key={label} style={[styles.figure, { flexBasis: FIGURE_WIDTH * fontScale }]}>
            <Label weight={700} size={20} color={color ?? palette.text}>
              {value}
            </Label>
            <Label size={12} color={palette.muted} lines={2}>
              {label}
            </Label>
          </View>
        ))}
      </View>
    </Pressable>
  );
}

// The activity: the changes of the pull requests that this phone saw, newest first.
export function ActivityScreen() {
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { log, unread, readAll } = useActivity();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const now = useNow();
  const events = filter === 'unread' ? log.events.filter((event) => isUnread(log, event)) : log.events;
  const groups = groupByDay(events, now);

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
        <View style={styles.top}>
          <Label weight={700} size={22} color={palette.text} style={styles.title}>
            Activity
          </Label>
          <View style={styles.grow} />
          <FilterPill palette={palette} />
          <FilterButton palette={palette} />
        </View>
        <View style={styles.controls}>
          <View style={styles.grow}>
            <Segmented
              palette={palette}
              label="Filter the activity"
              options={[
                { id: 'all', label: 'All' },
                { id: 'unread', label: `Unread · ${unread}` },
              ]}
              value={filter}
              onChange={setFilter}
              size={14}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mark all read"
            onPress={readAll}
            style={({ pressed }) => [
              styles.readAll,
              { backgroundColor: palette.surface, boxShadow: palette.cardShadow },
              pressed && styles.pressed,
            ]}
          >
            <Icon name="readAll" size={20} color={palette.accent} />
          </Pressable>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <TodayCard palette={palette} now={now} onPress={() => router.push('/day/today')} />
        {groups.length === 0 ? (
          <View style={styles.empty}>
            <Label weight={600} size={15} color={palette.text}>
              You're all caught up
            </Label>
            <Label size={13} color={palette.muted} lines={3} style={styles.centered}>
              New reviews, checks and merges show here.
            </Label>
          </View>
        ) : null}
        {groups.map((group) => (
          <View key={group.label} style={styles.section}>
            <GroupTitle palette={palette} title={group.label} small />
            <Card palette={palette}>
              {group.events.map((event, index) => (
                <EventRow
                  key={event.id}
                  event={event}
                  unread={isUnread(log, event)}
                  index={index}
                  palette={palette}
                  onOpen={() => router.push({ pathname: '/pull/[owner]/[repo]/[number]', params: routeOf(event) })}
                  onMerge={() => router.push({ pathname: '/merge/[owner]/[repo]/[number]', params: routeOf(event) })}
                />
              ))}
            </Card>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { paddingHorizontal: 16, paddingBottom: 10, gap: 8 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { minHeight: 44, lineHeight: 44, letterSpacing: -0.44 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  readAll: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 20, gap: 14 },
  section: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 10 },
  main: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingLeft: 12,
  },
  text: { flex: 1, minWidth: 0, gap: 1 },
  side: { alignItems: 'flex-end', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  empty: { paddingVertical: 32, paddingHorizontal: 12, alignItems: 'center', gap: 6 },
  centered: { textAlign: 'center' },
  grow: { flex: 1 },
  today: { borderRadius: 14, padding: 12, gap: 8 },
  todayHead: { flexDirection: 'row', alignItems: 'center', minHeight: 20 },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  figure: { flexGrow: 1, gap: 1 },
  pressed: { opacity: 0.6 },
});
