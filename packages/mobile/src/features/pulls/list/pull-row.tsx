import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { Pressable, StyleSheet, View } from 'react-native';
import { itemOf } from '@/features/block/world/world';
import { accountAvatar, agentAvatar } from '@/ui/avatars';
import { AvatarBadge, divider, Label, Pill, Pips } from '@/ui/kit';
import { well, type Palette } from '@/ui/theme';
import { JobCells } from '../jobs/job-cells';
import { jobsOf, jobsWords } from '../jobs/jobs';
import { PieceMark } from '../piece/piece-mark';
import {
  bestScore,
  placeOf,
  reviewerGlyph,
  reviewerWords,
  rowGlyph,
  shortName,
  stateWords,
  type Group,
} from './triage';

interface RowProps {
  report: PullRequestReport;
  group: Group;
  index: number;
  palette: Palette;
  at: Date;
  now: Date;
  onPress: () => void;
  onMerge: () => void;
}

/** The agent of a pull request, then its reviewers, each one with the badge of its status. */
function People({ report, palette }: { report: PullRequestReport; palette: Palette }) {
  const { agent, reviewers } = report;
  return (
    <View style={styles.people}>
      {agent.kind ? (
        <AvatarBadge
          palette={palette}
          avatar={agentAvatar(agent.kind, palette.scheme, palette.claude, well(palette, palette.claude, true))}
        />
      ) : null}
      {reviewers.length > 0 ? (
        <View style={styles.stack}>
          {reviewers.map((reviewer, index) => {
            const glyph = reviewerGlyph(reviewer.mark);
            return (
              <View key={`${index}:${reviewer.login}`} style={styles.overlap}>
                <AvatarBadge
                  palette={palette}
                  ringed
                  avatar={accountAvatar(reviewer.login, palette.scheme)}
                  badge={{ icon: glyph.icon, color: palette.tones[glyph.tone] }}
                />
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const spokenPeople = (report: PullRequestReport) =>
  [
    report.agent.kind && `Agent ${report.agent.kind}`,
    report.reviewers.length > 0 &&
      `Reviewers: ${report.reviewers.map((reviewer) => `${accountAvatar(reviewer.login, 'dark').name} ${reviewerWords(reviewer.mark)}`).join(', ')}`,
  ]
    .filter(Boolean)
    .join('. ');

/** One pull request of a list: its piece of the block, its title, its state and its place. */
export function PullRow({ report, group, index, palette, at, now, onPress, onMerge }: RowProps) {
  const glyph = rowGlyph(report);
  const color = palette.tones[glyph.tone];
  const place = placeOf(report, group, at, now);
  const state = stateWords(report);
  const jobs = jobsOf(report) ?? [];
  const words = jobsWords(jobs);
  // All green says nothing that the person must read here.
  const showsJobs = jobs.some((job) => job.state !== 'passed' && job.state !== 'skipped');
  const score = group === 'ready' ? bestScore(report.reviewers) : undefined;
  const { changes } = report;
  const spoken = [
    state,
    report.stalled && 'stalled',
    report.stale && 'stale',
    `${place.repo}${place.rest}`,
    report.title,
    words && `checks: ${words}`,
    spokenPeople(report),
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={[styles.row, divider(palette, index)]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={spoken}
        accessibilityHint="Shows the details"
        onPress={onPress}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <PieceMark
          piece={{
            title: report.title,
            number: report.number,
            kind: itemOf(report)?.kind ?? 'progress',
            ...(changes && { lines: changes.additions + changes.deletions }),
          }}
          icon={glyph.icon}
          color={color}
          palette={palette}
        />
        <View style={styles.text}>
          <Label weight={600} size={15} color={palette.text} lines={2} style={styles.title}>
            {report.title || 'No title'}
          </Label>
          {group === 'needs' ? (
            <Label weight={600} size={13} color={color} lines={2}>
              {state}
            </Label>
          ) : null}
          <View style={styles.place}>
            {group === 'reviewing' ? (
              <>
                <Label weight={500} size={13} color={color} style={styles.rest}>
                  {state}
                </Label>
                <Label size={13} color={palette.muted} style={styles.dot}>
                  ·
                </Label>
              </>
            ) : null}
            {score ? (
              <View style={styles.score}>
                <Pips palette={palette} score={score.score} total={score.total} color={palette.tones.green} />
              </View>
            ) : null}
            <Label size={13} color={palette.muted} style={styles.shrink}>
              {place.repo}
            </Label>
            <Label size={13} color={palette.muted} style={styles.rest}>
              {place.rest}
            </Label>
          </View>
        </View>
        {group === 'ready' ? null : (
          <View style={styles.side}>
            <People report={report} palette={palette} />
            {showsJobs ? <JobCells jobs={jobs} palette={palette} size={6} max={20} /> : null}
          </View>
        )}
      </Pressable>
      {group === 'ready' ? (
        <Pill
          label="Merge"
          accessibilityLabel={`Merge ${shortName(report)}`}
          onPress={onMerge}
          bg={palette.greenPill}
          fg={palette.greenText}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 12 },
  main: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: 12,
  },
  text: { flex: 1, minWidth: 0, gap: 2 },
  title: { lineHeight: 20 },
  place: { flexDirection: 'row', alignItems: 'center' },
  score: { paddingRight: 7 },
  dot: { marginHorizontal: 4 },
  rest: { flexShrink: 0 },
  shrink: { flexShrink: 1 },
  side: { alignItems: 'flex-end', gap: 8 },
  people: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stack: { flexDirection: 'row', paddingLeft: 6 },
  overlap: { marginLeft: -6 },
  pressed: { opacity: 0.6 },
});
