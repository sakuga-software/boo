import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { untilWords } from '@/features/quiet/quiet';
import { useQuiet } from '@/features/quiet/quiet-context';
import { useRelayContext } from '@/features/relay/relay-context';
import { Ghost } from '@/ui/ghost';
import { Icon } from '@/ui/icon';
import { BigButton, Label, Notice } from '@/ui/kit';
import { PALETTES } from '@/ui/theme';
import { formatTime } from '@/ui/time';
import { useNow } from '@/ui/use-now';
import { usePalette } from '@/ui/use-palette';
import { useRepoFilter } from '../filter/filter-context';
import { FilterButton, FilterPill } from '../filter/filter-control';
import { listView, liveBadge, type ListView } from './list';
import { useMergeToast } from '../merge/merge-toast';
import { usePullsContext } from '../state/pulls-context';

/**
 * The parts that the block and the list share: the header, the notices, the toast of a merge, and the
 * screens with no list. `children` draws the list that the relay gave.
 *
 * `sky`: the list starts with a picture that goes up to the top of the screen, behind the header. `children` gets the
 * height of the header. `away`: the person scrolled the picture away, so the header has a background again. `page`: the
 * same place for the list, with the color of the page.
 */
export function PullsFrame({
  children,
  sky = 'none',
  hidesHeader = false,
}: {
  children: (view: Extract<ListView, { at: Date }>, top: number) => ReactNode;
  sky?: 'none' | 'page' | 'behind' | 'away';
  /** The list shows one thing on all the screen. */
  hidesHeader?: boolean;
}) {
  const page = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const relay = useRelayContext();
  const { pulls, live, refresh } = usePullsContext();
  const toast = useMergeToast();
  const now = useNow();
  const quiet = useQuiet();
  const isFiltered = useRepoFilter().choice.length > 0;
  const view = listView(pulls);
  const signedIn = relay.state.status === 'signedIn' ? relay.state : undefined;
  const offline = 'stale' in view && view.stale !== undefined;
  const isOver = sky !== 'none' && 'at' in view;
  const palette = isOver && sky === 'behind' ? PALETTES.dark : page;
  const [top, setTop] = useState(0);
  const badge = liveBadge(live);

  let liveColor = palette.tones.green;
  let liveText = badge?.text ?? '';
  if (offline && 'at' in view) {
    liveColor = palette.tones.yellow;
    liveText = formatTime(view.at);
  } else if (badge) liveColor = palette.tones[badge.tone];

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
      <Ghost palette={palette} size={22} />
      {isFiltered ? (
        <FilterPill palette={palette} />
      ) : (
        <Label weight={700} size={22} color={palette.text} style={styles.brand}>
          boo
        </Label>
      )}
      <View style={styles.grow} />
      {liveText ? (
        <View
          accessibilityRole="text"
          accessibilityLabel={offline ? `Offline, showing the list of ${liveText}` : badge?.spoken}
          style={styles.live}
        >
          {offline ? (
            <Icon name="wifiOff" size={15} color={liveColor} strokeWidth={2.2} />
          ) : (
            <View style={[styles.liveDot, { backgroundColor: liveColor }]} />
          )}
          <Label weight={600} size={13} color={liveColor}>
            {liveText}
          </Label>
        </View>
      ) : null}
      <FilterButton palette={palette} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={quiet.until ? `Snoozed until ${untilWords(quiet.until, now)}` : 'Snooze notifications'}
        onPress={() => router.push('/snooze')}
        style={({ pressed }) => [
          styles.bell,
          { backgroundColor: quiet.until ? palette.noticeBg : palette.surface, boxShadow: palette.cardShadow },
          pressed && styles.pressed,
        ]}
      >
        <Icon
          name={quiet.until ? 'bellOff' : 'bell'}
          size={20}
          color={quiet.until ? palette.noticeText : palette.accent}
          strokeWidth={1.9}
        />
      </Pressable>
    </View>
  );

  let body;
  if (view.kind === 'first read')
    body = (
      <View style={styles.center}>
        <ActivityIndicator color={palette.muted} />
      </View>
    );
  else if (view.kind === 'failed')
    body = (
      <View style={styles.center}>
        <Ghost palette={palette} size={56} resting />
        <View accessible accessibilityRole="alert" style={styles.failed}>
          <Label weight={700} size={20} color={palette.text} lines={3} style={styles.centered}>
            boo cannot read your pull requests
          </Label>
          <Label size={14} color={palette.muted} lines={6} style={styles.centered}>
            {view.message}
          </Label>
        </View>
        <BigButton label="Try again" onPress={refresh} bg={palette.accent} fg={palette.onAccent} flex={false} />
      </View>
    );
  else body = children(view, isOver ? top : 0);

  return (
    <View style={[styles.screen, { backgroundColor: page.background }]}>
      <View
        pointerEvents={hidesHeader ? 'none' : 'box-none'}
        accessibilityElementsHidden={hidesHeader}
        importantForAccessibility={hidesHeader ? 'no-hide-descendants' : 'auto'}
        onLayout={({ nativeEvent }) => setTop(nativeEvent.layout.height)}
        style={
          isOver && [
            styles.over,
            sky !== 'behind' && { backgroundColor: page.background },
            hidesHeader && styles.hidden,
          ]
        }
      >
        {header}
        {signedIn?.installUrl ? (
          <View style={styles.banner}>
            <Notice palette={palette} action={{ label: 'Install', onPress: () => relay.install(signedIn.installUrl!) }}>
              <Label size={13} color={palette.noticeText}>
                The boo App is not installed on your accounts
              </Label>
            </Notice>
          </View>
        ) : null}
        {quiet.until ? (
          <View style={styles.banner}>
            <Notice
              palette={palette}
              action={quiet.snooze && { label: 'Resume', onPress: () => void quiet.snooze?.(undefined) }}
            >
              <Label size={13} color={palette.noticeText} lines={2}>
                {`Snoozed until ${untilWords(quiet.until, now)}.${
                  quiet.held ? ` ${quiet.held} change${quiet.held === 1 ? '' : 's'} wait for the recap.` : ''
                }`}
              </Label>
            </Notice>
          </View>
        ) : null}
        {offline && 'at' in view ? (
          <View style={styles.banner}>
            <Notice palette={palette} action={{ label: 'Retry', onPress: refresh }}>
              <Label
                size={13}
                color={palette.noticeText}
                accessibilityLabel={`${view.stale} The list is the one of ${formatTime(view.at)}.`}
              >
                {`Offline · showing ${formatTime(view.at)} · retrying every minute`}
              </Label>
            </Notice>
          </View>
        ) : null}
      </View>
      {body}
      {toast.merge ? (
        <View accessibilityRole="alert" style={[styles.toast, { backgroundColor: palette.toastBg }]}>
          <Icon name="merged" size={16} color={palette.toastAccent} />
          <Label size={14} color={palette.toastFg} style={styles.grow}>
            <Label weight={700} size={14} color={palette.toastFg}>{`${toast.merge.name} merged`}</Label>
            {toast.merge.branchDeleted ? ' · branch deleted' : ''}
          </Label>
          <Pressable accessibilityRole="button" onPress={() => router.navigate('/activity')} style={styles.toastLink}>
            <Label weight={700} size={14} color={palette.toastAccent}>
              View
            </Label>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  over: { position: 'absolute', left: 0, right: 0, top: 0, zIndex: 1 },
  hidden: { opacity: 0 },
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
  failed: { gap: 6 },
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
