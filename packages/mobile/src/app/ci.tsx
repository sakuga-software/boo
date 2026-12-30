import { Redirect, useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JobCells } from '../pulls/job-cells';
import { ciView, jobsTone, jobsWords } from '../pulls/jobs';
import { usePullsContext } from '../pulls/pulls-context';
import { shortName } from '../pulls/triage';
import { reportKey, routeOf } from '../pulls/view';
import { useRelayContext } from '../relay/relay-context';
import { Icon } from '../ui/icon';
import { Card, divider, Label } from '../ui/kit';
import { usePalette } from '../ui/use-palette';

// The CI of every open pull request: the ones with a job that fails come first.
export default function Ci() {
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const relay = useRelayContext();
  const { pulls, refresh } = usePullsContext();
  if (relay.state.status !== 'signedIn') return <Redirect href="/" />;
  const ci = ciView(pulls.state?.reports ?? []);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={8} style={styles.back}>
          <Icon name="chevronLeft" size={22} color={palette.accent} />
        </Pressable>
        <Label weight={700} size={18} color={palette.text} style={styles.grow}>
          CI
        </Label>
      </View>
      <ScrollView
        style={styles.grow}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={pulls.refreshing} onRefresh={refresh} tintColor={palette.muted} />}
      >
        {ci && ci.unfinished.length > 0 ? (
          <Card palette={palette}>
            {ci.unfinished.map(({ report, jobs }, index) => (
              <Pressable
                key={reportKey(report)}
                accessibilityRole="button"
                accessibilityLabel={`${shortName(report)}, ${jobsWords(jobs)}, ${report.title}`}
                accessibilityHint="Shows the jobs"
                onPress={() => router.push({ pathname: '/checks/[owner]/[repo]/[number]', params: routeOf(report) })}
                style={({ pressed }) => [styles.row, divider(palette, index), pressed && styles.pressed]}
              >
                <View style={styles.grow}>
                  <Label weight={600} size={15} color={palette.text}>
                    {report.title || shortName(report)}
                  </Label>
                  <Label size={13} color={palette.muted}>
                    {`${shortName(report)} · `}
                    <Label weight={600} size={13} color={palette.tones[jobsTone(jobs)]}>
                      {jobsWords(jobs)}
                    </Label>
                  </Label>
                </View>
                <JobCells jobs={jobs} palette={palette} size={10} max={16} />
              </Pressable>
            ))}
          </Card>
        ) : null}
        <View style={styles.green}>
          <Icon name="check" size={16} color={palette.tones.green} strokeWidth={2.6} />
          <Label size={14} color={palette.muted} style={styles.grow}>
            {`${ci?.green ?? 0} pull request${ci?.green === 1 ? '' : 's'} with green jobs only`}
          </Label>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, paddingBottom: 6 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  content: { paddingHorizontal: 16, paddingTop: 6, gap: 14 },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  green: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
});
