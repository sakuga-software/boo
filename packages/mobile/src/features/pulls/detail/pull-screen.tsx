import { agentName } from '@sakuga-software/boo-core/agents';
import type { PullRequestReport } from '@sakuga-software/boo-core/report';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ActionCard } from './action-card';
import { blockersOf, mainAction, type Blocker, type MainAction, type Target } from './blockers';
import { detailSections } from './detail';
import { JobCells } from '../jobs/job-cells';
import { jobsOf, jobsTone, jobsWords, type ReportJob } from '../jobs/jobs';
import { askLine, askStateOf, type PullAction } from '../state/actions';
import { usePullActions } from '../state/use-pull-actions';
import { usePullsContext } from '../state/pulls-context';
import { failedChecks, headTime, reviewerGlyph, reviewerWords, shortName, stateGlyph } from '../list/triage';
import { attentionLines } from '../read/reading';
import { routeOf } from '../view';
import { useRelayContext } from '@/features/relay/relay-context';
import { accountAvatar, agentAvatar } from '@/ui/avatars';
import { Icon } from '@/ui/icon';
import { AvatarBadge, BigButton, Card, divider, GroupTitle, Label, Notice, Pill, Pips, Well } from '@/ui/kit';
import { tint, well, type Palette } from '@/ui/theme';
import { formatTime, shortAgo } from '@/ui/time';
import { useNow } from '@/ui/use-now';
import { usePalette } from '@/ui/use-palette';

const toneOf = (palette: Palette, tone: Blocker['tone']) => (tone === 'claude' ? palette.claude : palette.tones[tone]);

/** A chip of the head: an icon and a word on a tint of their color. */
function Chip({
  palette,
  color,
  icon,
  label,
}: {
  palette: Palette;
  color: string;
  icon: Blocker['icon'];
  label: string;
}) {
  return (
    <View style={[styles.chip, { backgroundColor: well(palette, color) }]}>
      <Icon name={icon} size={14} color={color} strokeWidth={2.6} />
      <Label weight={600} size={13} color={color}>
        {label}
      </Label>
    </View>
  );
}

function Section({
  palette,
  title,
  count,
  countColor,
  countWeight,
  children,
}: {
  palette: Palette;
  title: string;
  count?: string;
  countColor?: string;
  countWeight?: 500 | 700;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <GroupTitle palette={palette} title={title} count={count} countColor={countColor} countWeight={countWeight} />
      {children}
    </View>
  );
}

const SUB_AGENT_TONES = { working: 'cyan', done: 'green', failed: 'red', stopped: 'gray' } as const;
const SESSION_TONES = { working: 'cyan', waiting: 'yellow', idle: 'gray', none: 'gray' } as const;

function AgentCard({ report, palette }: { report: PullRequestReport; palette: Palette }) {
  const { agent } = report;
  if (!agent.kind) return null;
  const avatar = agentAvatar(agent.kind, palette.scheme, palette.claude, well(palette, palette.claude, true));
  const sub = agent.subAgent;
  let status: string | undefined = sub?.state;
  if (!sub && agent.sessionState !== 'none') status = agent.sessionState;
  const statusTone = sub ? SUB_AGENT_TONES[sub.state] : SESSION_TONES[agent.sessionState];
  let where = 'on a computer of the team';
  if (agent.cloudSession) where = 'cloud session';
  else if (sub) where = `sub-agent of ${agentName(agent.kind)}`;
  return (
    <Section palette={palette} title="Agent">
      <Card palette={palette} style={styles.agent}>
        <AvatarBadge palette={palette} avatar={avatar} size={30} />
        <View style={styles.grow}>
          <Label weight={600} size={14} color={palette.text}>
            {sub?.description ?? avatar.name}
          </Label>
          <View style={styles.inline}>
            <Icon name="laptop" size={13} color={palette.muted} />
            <Label size={13} color={palette.muted} style={styles.shrink}>
              {where}
            </Label>
          </View>
        </View>
        {status ? (
          <View style={[styles.status, { backgroundColor: well(palette, palette.tones[statusTone]) }]}>
            <Label weight={700} size={12} color={palette.tones[statusTone]}>
              {status}
            </Label>
          </View>
        ) : null}
      </Card>
    </Section>
  );
}

function Reviewers({
  report,
  palette,
  now,
  askOf,
  onAsk,
}: {
  report: PullRequestReport;
  palette: Palette;
  now: Date;
  askOf: (report: PullRequestReport, reviewer: string) => PullAction | undefined;
  /** Undefined: the relay cannot ask a reviewer. */
  onAsk?: (reviewer: string) => void;
}) {
  const { reviewers } = report;
  if (reviewers.length === 0) return null;
  const onHead = reviewers.filter((reviewer) => reviewer.onHead).length;
  const back = report.notes.coderabbit?.kind === 'wait' ? new Date(report.notes.coderabbit.availableAt) : undefined;
  return (
    <Section
      palette={palette}
      title="Reviewers"
      count={`${onHead} of ${reviewers.length} on the last commit`}
      countWeight={500}
    >
      <Card palette={palette}>
        {reviewers.map((reviewer, index) => {
          const glyph = reviewerGlyph(reviewer.mark);
          const color = palette.tones[glyph.tone];
          const avatar = accountAvatar(reviewer.login, palette.scheme);
          let words = reviewerWords(reviewer.mark);
          if (reviewer.mark === 'stale') words = 'older commit only';
          if (reviewer.mark === 'quota' && back && /coderabbit/i.test(reviewer.login))
            words = `out of quota · back ${formatTime(back)}`;
          const line = askLine(reviewer, askOf(report, reviewer.login), now);
          const ask = onAsk && askStateOf(reviewer)?.can && !line?.busy ? onAsk : undefined;
          const score = reviewer.score;
          const scoreColor = score && score.score / score.total >= 0.8 ? palette.tones.green : palette.tones.yellow;
          return (
            <View key={`${index}:${reviewer.login}`} style={[styles.reviewer, divider(palette, index)]}>
              <AvatarBadge palette={palette} avatar={avatar} size={28} badge={{ icon: glyph.icon, color }} />
              <View style={styles.grow}>
                <Label weight={600} size={14} color={palette.text}>
                  {avatar.name}
                </Label>
                <Label size={13} color={line ? palette.tones[line.tone] : color} lines={3}>
                  {line?.words ?? words}
                </Label>
              </View>
              {ask ? (
                <Pill
                  label="Ask again"
                  icon="retry"
                  accessibilityLabel={`Ask ${avatar.name} for a new review`}
                  onPress={() => ask(reviewer.login)}
                  bg={tint(palette.accent, palette.scheme === 'dark' ? 0.16 : 0.1)}
                  fg={palette.accentText}
                />
              ) : null}
              {score && !ask ? (
                <View style={styles.inline} accessibilityLabel={`Score ${score.score} out of ${score.total}`}>
                  <Pips palette={palette} score={score.score} total={score.total} color={scoreColor} />
                  <Label weight={700} size={13} color={scoreColor}>
                    {`${score.score}/${score.total}`}
                  </Label>
                </View>
              ) : null}
              {ask ? null : (
                <Label size={12} color={palette.muted} style={styles.ago}>
                  {reviewer.at ? shortAgo(now, new Date(reviewer.at)) : ''}
                </Label>
              )}
            </View>
          );
        })}
      </Card>
    </Section>
  );
}

/** The jobs of the pull request, as squares and words. A tap shows the list. */
function Jobs({ jobs, palette, onOpen }: { jobs: readonly ReportJob[]; palette: Palette; onOpen: () => void }) {
  const words = jobsWords(jobs) ?? `${jobs.length} skipped`;
  return (
    <Section palette={palette} title="Checks">
      <Card palette={palette}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Checks: ${words}`}
          accessibilityHint="Shows each job"
          onPress={onOpen}
          style={({ pressed }) => [styles.jobs, pressed && styles.pressed]}
        >
          <View style={[styles.grow, styles.jobsText]}>
            <JobCells jobs={jobs} palette={palette} size={12} max={36} />
            <Label weight={600} size={14} color={palette.tones[jobsTone(jobs)]}>
              {words}
            </Label>
          </View>
          <Icon name="chevronRight" size={14} color={palette.muted} />
        </Pressable>
      </Card>
    </Section>
  );
}

// For a relay older than the jobs: it gives the names of the failing checks only.
function Checks({ report, palette, onOpen }: { report: PullRequestReport; palette: Palette; onOpen: () => void }) {
  const { checks } = report;
  const failed = failedChecks(checks);
  const segments = [
    ...Array<string>(checks.passed).fill(palette.tones.green),
    ...Array<string>(failed.length).fill(palette.tones.red),
    ...Array<string>(checks.reviewerErrors.length).fill(palette.tones.yellow),
    ...Array<string>(checks.running).fill(tint(palette.tones.yellow, 0.5)),
    ...Array<string>(checks.skipped + checks.quota).fill(palette.pipOff),
  ];
  if (segments.length === 0) return null;
  const spoken = [
    `${checks.passed} checks passed`,
    failed.length && `${failed.length} failing`,
    checks.running && `${checks.running} running`,
  ]
    .filter(Boolean)
    .join(', ');
  const lines: { icon: Blocker['icon']; color: string; name: string; note: string }[] = [
    ...failed.map((name) => ({ icon: 'x' as const, color: palette.tones.red, name, note: 'failing' })),
    ...checks.reviewerErrors.map(({ check }) => ({
      icon: 'warn' as const,
      color: palette.tones.yellow,
      name: check,
      note: 'bot failed',
    })),
  ];
  if (checks.running > 0)
    lines.push({ icon: 'reviewing', color: palette.tones.yellow, name: `${checks.running} running`, note: '' });
  return (
    <Section palette={palette} title="Checks">
      <Card palette={palette} style={styles.checks}>
        <View accessibilityRole="image" accessibilityLabel={spoken} style={styles.segments}>
          {segments.map((color, index) => (
            <View key={index} style={[styles.segment, { backgroundColor: color }]} />
          ))}
        </View>
        {lines.map((line, index) => (
          <View key={`${index}:${line.name}`} style={[styles.checkLine, divider(palette, index)]}>
            <Icon name={line.icon} size={16} color={line.color} strokeWidth={2.6} />
            <Label size={14} color={palette.text} style={styles.grow}>
              {line.name}
            </Label>
            <Label size={13} color={palette.muted}>
              {line.note}
            </Label>
          </View>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Opens the checks on GitHub"
          onPress={onOpen}
          style={({ pressed }) => [styles.checkLine, divider(palette, lines.length), pressed && styles.pressed]}
        >
          <Icon name="check" size={16} color={palette.tones.green} strokeWidth={2.6} />
          <Label size={14} color={palette.text} style={styles.grow}>
            {`${checks.passed} passed`}
          </Label>
          <Icon name="chevronRight" size={14} color={palette.muted} />
        </Pressable>
      </Card>
    </Section>
  );
}

// The details of one pull request: what blocks its merge, its agent, its reviewers and its checks.
export function PullScreen() {
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const relay = useRelayContext();
  const { pulls, refresh } = usePullsContext();
  const { owner, repo, number } = useLocalSearchParams<{ owner: string; repo: string; number: string }>();
  const [failedToOpen, setFailedToOpen] = useState<string>();
  const now = useNow();
  const reports = pulls.state?.reports ?? [];
  const report = reports.find((item) => item.repo === `${owner}/${repo}` && String(item.number) === number);
  const { powers, open, act, askOf, rerun } = usePullActions(report, now, setFailedToOpen);
  if (relay.state.status !== 'signedIn') return <Redirect href="/" />;

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const isBusy = (target: Target) =>
    (typeof target === 'object' && target.kind === 'rerun' && rerun?.busy === true) ||
    (typeof target === 'object' && target.kind === 'ask' && asking(target.reviewer));
  const asking = (login: string) => {
    const reviewer = report?.reviewers.find((item) => item.login === login);
    return Boolean(report && reviewer && askLine(reviewer, askOf(report, login), now)?.busy);
  };

  let body: ReactNode;
  let bar: ReactNode = null;
  if (!report || !pulls.state)
    body = (
      <Label size={16} color={palette.text} lines={3} style={styles.missing}>
        {`${owner}/${repo}#${number} is no longer in the list of the relay.`}
      </Label>
    );
  else {
    const at = new Date(pulls.state.at);
    const glyph = stateGlyph(report);
    const tone = palette.tones[glyph.tone];
    const blockers = blockersOf(report, reports, powers);
    const head = headTime(report, at);
    const changes = report.changes ?? null;
    const left = report.state === 'merged' || report.state === 'closed';
    const notes = detailSections(report, reports, at, now).filter(
      ({ label }) => label === 'notes' || label === 'merged',
    );
    const main = mainAction(report, blockers, powers);
    const jobs = jobsOf(report);
    let checks: ReactNode = null;
    if (!jobs) checks = <Checks report={report} palette={palette} onOpen={() => open('checks')} />;
    else if (jobs.length > 0) {
      const showJobs = () => router.push({ pathname: '/checks/[owner]/[repo]/[number]', params: routeOf(report) });
      checks = <Jobs jobs={jobs} palette={palette} onOpen={showJobs} />;
    }
    const read = () => router.push({ pathname: '/read/[owner]/[repo]/[number]', params: routeOf(report) });
    body = (
      <>
        <View style={styles.head}>
          <View style={styles.chips}>
            <Chip palette={palette} color={tone} icon={glyph.icon} label={report.state} />
            {report.stalled ? <Chip palette={palette} color={palette.tones.yellow} icon="zz" label="stalled" /> : null}
            {report.stale ? <Chip palette={palette} color={palette.tones.gray} icon="stale" label="stale" /> : null}
            <View style={styles.grow} />
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="Open on GitHub"
              onPress={() => open('pull')}
              style={styles.icon}
            >
              <Icon name="external" size={20} color={palette.accent} strokeWidth={1.9} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={back} style={styles.icon}>
              <Icon name="x" size={20} color={palette.accent} strokeWidth={2.2} />
            </Pressable>
          </View>
          <Label weight={600} size={20} color={palette.text} lines={2} style={styles.title}>
            {report.title || 'No title'}
          </Label>
          <View style={styles.meta}>
            <Label size={13} color={palette.muted} style={styles.shrink}>
              {`${shortName(report)}${report.base ? ` → ${report.base}` : ''}`}
              {changes ? (
                <>
                  {' · '}
                  <Label weight={600} size={13} color={palette.tones.green}>{`+${changes.additions}`}</Label>{' '}
                  <Label weight={600} size={13} color={palette.tones.red}>{`−${changes.deletions}`}</Label>
                  {' ·'}
                </>
              ) : null}
            </Label>
            {changes ? <Icon name="file" size={13} color={palette.muted} /> : null}
            <Label size={13} color={palette.muted} style={styles.shrink}>
              {[
                changes && `${changes.files} file${changes.files === 1 ? '' : 's'}`,
                head && `last commit ${shortAgo(now, head)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Label>
          </View>
        </View>
        {attentionLines(report).map((line) => (
          <Notice key={line} palette={palette} icon="flag">
            <Label weight={600} size={14} color={palette.noticeText} lines={5}>
              {line}
            </Label>
          </Notice>
        ))}
        {report.error ? null : (
          <Card palette={palette}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Read the change"
              accessibilityHint="Shows the recordings, the description and the files"
              onPress={read}
              style={({ pressed }) => [styles.jobs, pressed && styles.pressed]}
            >
              <Well palette={palette} icon="eye" color={palette.accent} size={36} iconSize={20} />
              <View style={styles.grow}>
                <Label weight={600} size={15} color={palette.text}>
                  Read the change
                </Label>
                <Label size={13} color={palette.muted}>
                  Recordings, description and files
                </Label>
              </View>
              <Icon name="chevronRight" size={14} color={palette.muted} />
            </Pressable>
          </Card>
        )}
        {rerun && !left ? <ActionCard progress={rerun} palette={palette} onGitHub={() => open('checks')} /> : null}
        {blockers.length > 0 ? (
          <Section
            palette={palette}
            title="What blocks the merge"
            count={String(blockers.length)}
            countColor={palette.tones.red}
          >
            <Card palette={palette}>
              {blockers.map((blocker, index) => {
                const color = toneOf(palette, blocker.tone);
                return (
                  <View key={`${index}:${blocker.what}`} style={[styles.blocker, divider(palette, index)]}>
                    <Well palette={palette} icon={blocker.icon} color={color} />
                    <View style={[styles.grow, styles.blockerText]}>
                      <Label weight={600} size={14} color={palette.text} lines={2}>
                        {blocker.what}
                      </Label>
                      <Label size={13} color={palette.muted} lines={3}>
                        {blocker.why}
                      </Label>
                    </View>
                    {blocker.action && !isBusy(blocker.action.target) ? (
                      <Pill
                        label={blocker.action.label}
                        icon={blocker.action.icon}
                        accessibilityLabel={`${blocker.action.label}: ${blocker.what}${
                          typeof blocker.action.target === 'string' ? ', on GitHub' : ''
                        }`}
                        onPress={() => void act(blocker.action!.target)}
                        bg={tint(palette.accent, palette.scheme === 'dark' ? 0.16 : 0.1)}
                        fg={palette.accentText}
                      />
                    ) : null}
                  </View>
                );
              })}
            </Card>
          </Section>
        ) : null}
        <AgentCard report={report} palette={palette} />
        {left || report.error ? null : (
          <Reviewers
            report={report}
            palette={palette}
            now={now}
            askOf={askOf}
            {...(powers.ask !== 'permission' && {
              onAsk: (reviewer: string) => void act({ kind: 'ask', reviewer }),
            })}
          />
        )}
        {left || report.error ? null : checks}
        {notes.length > 0 ? (
          <Section palette={palette} title="Notes">
            <Card palette={palette} style={styles.notes}>
              {notes
                .flatMap(({ lines }) => lines)
                .map((line, index) => (
                  <Label key={index} size={13} color={palette.muted} lines={4}>
                    {line.map(({ text }) => text).join('')}
                  </Label>
                ))}
            </Card>
          </Section>
        ) : null}
        {failedToOpen ? (
          <Label size={13} color={palette.tones.red} lines={3}>
            {`The phone could not open ${failedToOpen}.`}
          </Label>
        ) : null}
      </>
    );
    const merge = () =>
      router.push({
        pathname: '/merge/[owner]/[repo]/[number]',
        // The merge is for the commit that these details show.
        params: { owner: owner!, repo: repo!, number: number!, ...(report.headSha && { sha: report.headSha }) },
      });
    const go = (next: MainAction['do']) => {
      if (next === 'merge') merge();
      else if (next === 'read') read();
      else void act(next);
    };
    const busy = main.do !== 'merge' && main.do !== 'read' && isBusy(main.do);
    bar = (
      <View
        style={[
          styles.bar,
          { paddingBottom: Math.max(insets.bottom, 12), backgroundColor: palette.bar, borderTopColor: palette.barLine },
        ]}
      >
        <BigButton
          label={busy ? 'In progress' : main.label}
          icon={busy ? 'reviewing' : main.icon}
          onPress={() => go(main.do)}
          disabled={busy}
          bg={busy ? palette.disabledBg : palette.accent}
          fg={busy ? palette.disabledFg : palette.onAccent}
          size={16}
        />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      {/* The native sheet gives a wrong size to a list that it finds. It does not look in a view that stays. */}
      <View collapsable={false} style={styles.grow}>
        <View collapsable={false} style={styles.grow}>
          <ScrollView
            style={styles.grow}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={pulls.refreshing} onRefresh={refresh} tintColor={palette.muted} />
            }
          >
            {body}
          </ScrollView>
        </View>
      </View>
      {bar}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  icon: { width: 44, height: 44, marginVertical: -9, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 26, paddingBottom: 20, gap: 18 },
  head: { gap: 7 },
  chips: { flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: -10 },
  chip: {
    height: 26,
    paddingLeft: 7,
    paddingRight: 9,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  title: { lineHeight: 25 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  section: { gap: 7 },
  blocker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingLeft: 12,
    paddingRight: 8,
  },
  blockerText: { gap: 1, paddingVertical: 4 },
  agent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 14,
  },
  status: { height: 24, paddingHorizontal: 8, borderRadius: 7, justifyContent: 'center' },
  reviewer: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingRight: 14 },
  ago: { width: 30, textAlign: 'right' },
  jobs: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  jobsText: { gap: 9 },
  checks: { paddingTop: 12, paddingBottom: 4, paddingLeft: 12, paddingRight: 14, gap: 6 },
  segments: { flexDirection: 'row', gap: 3 },
  segment: { flex: 1, height: 6, borderRadius: 3 },
  checkLine: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 10 },
  notes: { paddingVertical: 10, paddingHorizontal: 14, gap: 6 },
  bar: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 10,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
  },
  missing: { padding: 24, textAlign: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  grow: { flex: 1, minWidth: 0 },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
});
