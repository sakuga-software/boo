import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '@/ui/icon';
import { Label } from '@/ui/kit';
import type { Palette } from '@/ui/theme';
import { ciView, jobView, unfinishedCounts } from './jobs';

/** The counts of the CI jobs that fail, run or wait, in all the pull requests. A tap shows them. */
export function CiRow({ reports, palette }: { reports: readonly PullRequestReport[]; palette: Palette }) {
  const router = useRouter();
  const ci = ciView(reports);
  if (!ci) return null;
  const ciCounts = unfinishedCounts(ci.jobs);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`CI: ${ciCounts.map(({ state, count }) => `${count} ${jobView(state).word}`).join(', ') || 'no job fails, runs or waits'}`}
      accessibilityHint="Shows the jobs of each pull request"
      onPress={() => router.push('/ci')}
      style={({ pressed }) => [
        styles.ci,
        { backgroundColor: palette.surface, boxShadow: palette.cardShadow },
        pressed && styles.pressed,
      ]}
    >
      <Icon name="jobs" size={16} color={palette.muted} />
      <Label weight={600} size={14} color={palette.text2}>
        CI
      </Label>
      <View style={styles.ciCounts}>
        {ciCounts.length === 0 ? (
          <Label size={13} color={palette.muted}>
            nothing fails or runs
          </Label>
        ) : (
          ciCounts.map(({ state, count }) => {
            const { icon, tone, word } = jobView(state);
            return (
              <View key={state} style={styles.ciCount}>
                <Icon name={icon} size={14} color={palette.tones[tone]} strokeWidth={2.6} />
                <Label weight={600} size={13} color={palette.tones[tone]}>
                  {`${count} ${word}`}
                </Label>
              </View>
            );
          })
        )}
      </View>
      <Icon name="chevronRight" size={14} color={palette.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
  pressed: { opacity: 0.6 },
});
