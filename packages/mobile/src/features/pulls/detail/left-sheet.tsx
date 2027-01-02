import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { LeftState } from './use-left-pull';
import type { LeftPull } from './merged';
import { JobCells } from '../jobs/job-cells';
import { jobsOf, jobsTone, jobsWords } from '../jobs/jobs';
import { reviewerGlyph, shortName } from '../list/triage';
import { dateOf, dayTitle } from '@/features/day/day';
import { accountAvatar } from '@/ui/avatars';
import { Icon } from '@/ui/icon';
import { AvatarBadge, Card, divider, Label, Pips, Well } from '@/ui/kit';
import { well, type Palette } from '@/ui/theme';
import { formatTime } from '@/ui/time';

/** Who merged it and when. A tap goes to its day. */
function Merge({ pull, palette, now }: { pull: LeftPull & { mergedAt: string }; palette: Palette; now: Date }) {
  const router = useRouter();
  // With a large text, the name needs all the width.
  const isLarge = useWindowDimensions().fontScale > 1.3;
  const at = new Date(pull.mergedAt);
  const date = dateOf(at);
  const when = `${dayTitle(date, now)} at ${formatTime(at)}`;
  const who = pull.mergedBy ? `Merged by ${pull.mergedBy}` : 'Merged';
  return (
    <Card palette={palette}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${who}, ${when}`}
        accessibilityHint="Shows all the work of this day"
        // The day is a screen under the sheet: the sheet closes first.
        onPress={() => router.dismissTo({ pathname: '/day/[date]', params: { date } })}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        {pull.mergedBy ? (
          <AvatarBadge
            palette={palette}
            avatar={accountAvatar(pull.mergedBy, palette.scheme)}
            size={36}
            badge={{ icon: 'merged', color: palette.tones.magenta }}
          />
        ) : (
          <Well palette={palette} icon="merged" color={palette.tones.magenta} size={36} iconSize={18} />
        )}
        <View style={styles.grow}>
          <Label weight={600} size={15} color={palette.text} lines={2}>
            {who}
          </Label>
          <Label size={13} color={palette.muted} lines={2}>
            {when}
          </Label>
        </View>
        {isLarge ? null : (
          <Label weight={600} size={13} color={palette.accentText}>
            See the day
          </Label>
        )}
        <Icon name="chevronRight" size={14} color={palette.muted} />
      </Pressable>
    </Card>
  );
}

/** The scores and the checks of the last commit. */
function Proofs({ pull, palette }: { pull: LeftPull; palette: Palette }) {
  const reviewers = (pull.reviewers ?? []).filter(({ score, verdict }) => score || verdict);
  const jobs = (pull.checks && jobsOf({ checks: pull.checks })) ?? [];
  const words = jobsWords(jobs);
  if (reviewers.length === 0 && !words) return null;
  return (
    <Card palette={palette}>
      {reviewers.map(({ login, mark, verdict, score }, index) => {
        const avatar = accountAvatar(login, palette.scheme);
        const glyph = reviewerGlyph(mark);
        const good = score !== null && score.score / score.total >= 0.8;
        const color = palette.tones[good ? 'green' : 'yellow'];
        return (
          <View key={login} accessible style={[styles.row, divider(palette, index)]}>
            <AvatarBadge
              palette={palette}
              avatar={avatar}
              size={28}
              badge={{ icon: glyph.icon, color: palette.tones[glyph.tone] }}
            />
            <View style={styles.grow}>
              <Label weight={600} size={14} color={palette.text}>
                {avatar.name}
              </Label>
              <Label size={13} color={palette.muted}>
                {mark === 'stale' ? 'reviewed an older commit' : (verdict ?? mark)}
              </Label>
            </View>
            {score ? (
              <View style={styles.score} accessibilityLabel={`Score ${score.score} out of ${score.total}`}>
                <Pips palette={palette} score={score.score} total={score.total} color={color} />
                <Label weight={700} size={13} color={color}>
                  {`${score.score}/${score.total}`}
                </Label>
              </View>
            ) : null}
          </View>
        );
      })}
      {words ? (
        <View
          accessible
          accessibilityLabel={`Checks: ${words}`}
          style={[styles.row, divider(palette, reviewers.length)]}
        >
          <JobCells jobs={jobs} palette={palette} size={10} max={24} />
          <Label weight={600} size={14} color={palette.tones[jobsTone(jobs)]} style={styles.end} lines={2}>
            {words}
          </Label>
        </View>
      ) : null}
    </Card>
  );
}

/** The sheet of a pull request that is merged, closed or out of the list. It has nothing to do any more. */
export function LeftSheet({
  state,
  palette,
  now,
  onGitHub,
  onClose,
}: {
  state: LeftState & { pull: LeftPull };
  palette: Palette;
  now: Date;
  onGitHub: () => void;
  onClose: () => void;
}) {
  const { pull, status, message, retry } = state;
  const merged = pull.state === 'merged';
  const color = merged ? palette.tones.magenta : palette.tones.gray;
  const { changes } = pull;
  const files = changes && `${changes.files} file${changes.files === 1 ? '' : 's'}`;
  const loading = status === 'loading';
  const noProofs = status === 'ready' && merged && !pull.reviewers;
  let words = pull.state;
  if (pull.state === 'unknown') words = loading ? 'reading' : 'not in the list';
  return (
    <>
      <View style={styles.head}>
        <View style={styles.chips}>
          <View style={[styles.chip, { backgroundColor: well(palette, color) }]}>
            <Icon name={merged ? 'merged' : 'stale'} size={14} color={color} strokeWidth={2.6} />
            <Label weight={600} size={13} color={color}>
              {words}
            </Label>
          </View>
          <View style={styles.grow} />
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Open on GitHub"
            onPress={onGitHub}
            style={styles.icon}
          >
            <Icon name="external" size={20} color={palette.accent} strokeWidth={1.9} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.icon}>
            <Icon name="x" size={20} color={palette.accent} strokeWidth={2.2} />
          </Pressable>
        </View>
        <Label weight={600} size={20} color={palette.text} lines={3} style={styles.title}>
          {pull.title ?? shortName(pull)}
        </Label>
        <Label size={13} color={palette.muted} lines={2}>
          {`${shortName(pull)}${pull.base ? ` → ${pull.base}` : ''}`}
          {changes ? (
            <>
              {' · '}
              <Label weight={600} size={13} color={palette.tones.green}>{`+${changes.additions}`}</Label>{' '}
              <Label weight={600} size={13} color={palette.tones.red}>{`−${changes.deletions}`}</Label>
              {` · ${files}`}
            </>
          ) : null}
        </Label>
      </View>
      {merged && pull.mergedAt ? (
        <Merge pull={{ ...pull, mergedAt: pull.mergedAt }} palette={palette} now={now} />
      ) : null}
      <Proofs pull={pull} palette={palette} />
      {loading && !pull.reviewers ? (
        <ActivityIndicator color={palette.muted} accessibilityLabel="Reading the pull request" />
      ) : null}
      {noProofs ? (
        <Label size={13} color={palette.muted} lines={3}>
          The relay does not have its score and its checks.
        </Label>
      ) : null}
      {status === 'failed' && !pull.reviewers ? (
        <View accessibilityRole="alert" style={styles.failed}>
          <Label size={14} color={palette.muted} lines={4} style={styles.grow}>
            {message}
          </Label>
          <Pressable accessibilityRole="button" onPress={retry} style={styles.retry}>
            <Label weight={600} size={14} color={palette.accentText}>
              Try again
            </Label>
          </Pressable>
        </View>
      ) : null}
      {status === 'ready' && pull.state === 'unknown' ? (
        <Label size={14} color={palette.muted} lines={4}>
          The relay does not follow it any more. GitHub has all of it.
        </Label>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  head: { gap: 7 },
  title: { lineHeight: 25 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: -10 },
  chip: {
    minHeight: 26,
    paddingLeft: 7,
    paddingRight: 9,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  icon: { width: 44, height: 44, marginVertical: -9, alignItems: 'center', justifyContent: 'center' },
  row: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  score: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  end: { flex: 1, textAlign: 'right' },
  failed: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  retry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
});
