import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { JobCells } from './job-cells';
import { jobsOf, jobsTone, jobsWords, jobTime, jobView } from './jobs';
import { ActionCard } from '../detail/action-card';
import { namesOf, rerunnable, stillRuns } from '../state/actions';
import { usePullActions } from '../state/use-pull-actions';
import { usePullsContext } from '../state/pulls-context';
import { useRelayContext } from '@/features/relay/relay-context';
import { Icon } from '@/ui/icon';
import { BigButton, Card, divider, Label } from '@/ui/kit';
import { useNow } from '@/ui/use-now';
import { usePalette } from '@/ui/use-palette';

// The jobs of one pull request: what fails, what runs, and how long each one took.
export function ChecksScreen() {
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const relay = useRelayContext();
  const { pulls, refresh } = usePullsContext();
  const { owner, repo, number } = useLocalSearchParams<{ owner: string; repo: string; number: string }>();
  const [failedToOpen, setFailedToOpen] = useState<string>();
  const now = useNow();
  const report = pulls.state?.reports.find(
    (item) => item.repo === `${owner}/${repo}` && String(item.number) === number,
  );
  const { powers, act, rerun, open: openTarget } = usePullActions(report, now, setFailedToOpen);
  if (relay.state.status !== 'signedIn') return <Redirect href="/" />;

  const jobs = (report && jobsOf(report)) ?? [];
  const words = jobsWords(jobs);
  const failed = report ? rerunnable(report) : [];
  const can = powers.rerun === 'yes' || powers.rerun === 'unknown';
  const again = report && failed.length > 0 && can && !rerun?.busy && !stillRuns(report);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const open = (url: string) =>
    void Linking.openURL(url).then(
      () => setFailedToOpen(undefined),
      () => setFailedToOpen(url),
    );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={8} style={styles.back}>
          <Icon name="chevronLeft" size={22} color={palette.accent} />
        </Pressable>
        <Label weight={700} size={18} color={palette.text} style={styles.grow}>
          {`Checks of ${repo}#${number}`}
        </Label>
      </View>
      <ScrollView
        style={styles.grow}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={pulls.refreshing} onRefresh={refresh} tintColor={palette.muted} />}
      >
        {jobs.length === 0 ? (
          <Label size={15} color={palette.muted} lines={3}>
            {report ? 'No check on the last commit.' : 'This pull request is no longer in the list of the relay.'}
          </Label>
        ) : (
          <>
            <View style={styles.summary}>
              <JobCells jobs={jobs} palette={palette} size={jobs.length > 24 ? 12 : 20} max={48} />
              {words ? (
                <Label weight={700} size={16} color={palette.tones[jobsTone(jobs)]} lines={2}>
                  {words}
                </Label>
              ) : null}
            </View>
            {rerun ? <ActionCard progress={rerun} palette={palette} onGitHub={() => openTarget('checks')} /> : null}
            {again ? (
              <View style={styles.again}>
                <BigButton
                  label={`Re-run ${namesOf(failed.map(({ name }) => name))}`}
                  icon="retry"
                  onPress={() => void act({ kind: 'rerun' })}
                  bg={palette.accent}
                  fg={palette.onAccent}
                />
              </View>
            ) : null}
            <Card palette={palette}>
              {jobs.map((job, index) => {
                const { icon, tone, word } = jobView(job.state);
                const time = jobTime(job, now);
                const note = [job.workflow !== job.name && job.workflow, job.state !== 'passed' && word]
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <Pressable
                    key={`${index}:${job.name}`}
                    accessibilityRole="link"
                    accessibilityLabel={[job.name, job.workflow, word, time].filter(Boolean).join(', ')}
                    accessibilityHint={job.url ? 'Opens the log' : undefined}
                    disabled={!job.url}
                    onPress={() => job.url && open(job.url)}
                    style={({ pressed }) => [styles.job, divider(palette, index), pressed && styles.pressed]}
                  >
                    <Icon name={icon} size={18} color={palette.tones[tone]} strokeWidth={2.6} />
                    <View style={styles.grow}>
                      <Label weight={600} size={15} color={palette.text}>
                        {job.name}
                      </Label>
                      {note ? (
                        <Label size={13} color={palette.muted}>
                          {note}
                        </Label>
                      ) : null}
                    </View>
                    {time ? (
                      <Label size={13} color={palette.muted}>
                        {time}
                      </Label>
                    ) : null}
                    {job.url ? <Icon name="chevronRight" size={14} color={palette.muted} /> : null}
                  </Pressable>
                );
              })}
            </Card>
          </>
        )}
        {failedToOpen ? (
          <Label size={13} color={palette.tones.red} lines={3}>
            {`The phone could not open ${failedToOpen}.`}
          </Label>
        ) : null}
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
  content: { paddingHorizontal: 16, paddingTop: 6, gap: 16 },
  summary: { gap: 10 },
  again: { flexDirection: 'row' },
  job: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
    paddingHorizontal: 14,
  },
});
