import { blocksOf, reviewNote, type Block, type MediaLink, type ReadFile } from '@sakuga-software/boo-core/reading';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scoreTone } from '../../../../pulls/detail';
import { usePullsContext } from '../../../../pulls/pulls-context';
import {
  diffLines,
  headsDiffer,
  noPatch,
  sortedMedia,
  verdictOf,
  type DiffLine,
  type Verdict,
} from '../../../../pulls/reading';
import { shortName } from '../../../../pulls/triage';
import { useReading } from '../../../../pulls/use-reading';
import { useRelayContext } from '../../../../relay/relay-context';
import { Icon } from '../../../../ui/icon';
import { BigButton, Card, divider, GroupTitle, Label, Notice, Pips, Well } from '../../../../ui/kit';
import { tint, type Palette } from '../../../../ui/theme';
import { usePalette } from '../../../../ui/use-palette';

const FEW_BLOCKS = 6;
const FEW_FILES = 30;
const LINES_AT_ONCE = 200;
const MEDIA_ICON = { video: 'play', image: 'image', file: 'file' } as const;
const MEDIA_WORD = { video: 'Recording', image: 'Picture', file: 'File' } as const;
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

function More({ palette, label, onPress }: { palette: Palette; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.more, pressed && styles.pressed]}
    >
      <Label weight={600} size={14} color={palette.accentText}>
        {label}
      </Label>
    </Pressable>
  );
}

function VerdictCard({ verdict, note, palette }: { verdict: Verdict; note: string | undefined; palette: Palette }) {
  const color = palette.tones[verdict.tone];
  const { score } = verdict;
  const scoreColor = score ? palette.tones[scoreTone(score)] : color;
  return (
    <Card palette={palette} style={styles.verdict}>
      <View style={styles.verdictHead}>
        <Label weight={700} size={20} color={color} lines={2} style={styles.grow}>
          {verdict.title}
        </Label>
        {score ? (
          <View accessible accessibilityLabel={`Score ${score.score} out of ${score.total}`} style={styles.score}>
            <Label weight={700} size={20} color={scoreColor}>
              {`${score.score}/${score.total}`}
            </Label>
            <Pips palette={palette} score={score.score} total={score.total} color={scoreColor} />
          </View>
        ) : null}
      </View>
      {verdict.proofs.map((proof, index) => (
        <View key={`${index}:${proof.text}`} style={styles.proof}>
          <Icon name={proof.icon} size={16} color={palette.tones[proof.tone]} strokeWidth={2.6} />
          <Label size={14} color={palette.text} lines={2} style={styles.grow}>
            {proof.text}
          </Label>
        </View>
      ))}
      {note ? (
        <Label size={14} color={palette.muted} lines={8} style={styles.note}>
          {note}
        </Label>
      ) : null}
    </Card>
  );
}

function Media({
  media,
  palette,
  onOpen,
}: {
  media: readonly MediaLink[];
  palette: Palette;
  onOpen: (link: MediaLink) => void;
}) {
  if (media.length === 0) return null;
  return (
    <View style={styles.section}>
      <GroupTitle palette={palette} title="Recordings and pictures" count={String(media.length)} />
      <Card palette={palette}>
        {media.map((link, index) => (
          <Pressable
            key={link.url}
            accessibilityRole="link"
            accessibilityLabel={`${MEDIA_WORD[link.kind]}: ${link.name}`}
            onPress={() => onOpen(link)}
            style={({ pressed }) => [styles.media, divider(palette, index), pressed && styles.pressed]}
          >
            <Well palette={palette} icon={MEDIA_ICON[link.kind]} color={palette.accent} size={36} iconSize={18} />
            <Label weight={600} size={15} color={palette.text} lines={2} style={styles.grow}>
              {link.name}
            </Label>
            <Icon name="chevronRight" size={14} color={palette.muted} />
          </Pressable>
        ))}
      </Card>
    </View>
  );
}

function BlockView({ block, palette }: { block: Block; palette: Palette }) {
  if (block.kind === 'heading')
    return (
      <Label weight={700} size={15} color={palette.text} lines={3} style={styles.heading}>
        {block.text}
      </Label>
    );
  if (block.kind === 'code')
    return (
      <Text style={[styles.code, { color: palette.text2, backgroundColor: palette.background }]}>{block.text}</Text>
    );
  const text = (
    <Label size={15} color={palette.text2} lines={0} style={[styles.prose, styles.grow]}>
      {block.text}
    </Label>
  );
  if (block.kind === 'text') return <View style={styles.item}>{text}</View>;
  return (
    <View style={[styles.item, { paddingLeft: (block.depth ?? 0) * 14 }]}>
      <View style={[styles.bullet, { backgroundColor: palette.muted }]} />
      {text}
    </View>
  );
}

function Description({ body, palette }: { body: string; palette: Palette }) {
  const [all, setAll] = useState(false);
  const blocks = blocksOf(body);
  // A heading does not end the short list: its text is under it.
  const few = blocks[FEW_BLOCKS - 1]?.kind === 'heading' ? FEW_BLOCKS - 1 : FEW_BLOCKS;
  const shown = all ? blocks : blocks.slice(0, few);
  return (
    <View style={styles.section}>
      <GroupTitle palette={palette} title="Description" />
      <Card palette={palette} style={styles.description}>
        {blocks.length === 0 ? (
          <Label size={15} color={palette.muted}>
            The author wrote no description.
          </Label>
        ) : null}
        {shown.map((block, index) => (
          <BlockView key={index} block={block} palette={palette} />
        ))}
        {shown.length < blocks.length ? <More palette={palette} label="Read all" onPress={() => setAll(true)} /> : null}
      </Card>
    </View>
  );
}

function Diff({ file, palette, onOpen }: { file: ReadFile; palette: Palette; onOpen: () => void }) {
  const [limit, setLimit] = useState(LINES_AT_ONCE);
  if (file.patch === null)
    return (
      <View style={styles.noPatch}>
        <Label size={14} color={palette.muted} lines={2}>
          {noPatch(file)}
        </Label>
        <More palette={palette} label="Open on GitHub" onPress={onOpen} />
      </View>
    );
  const lines = diffLines(file.patch);
  const color: Record<DiffLine['kind'], string> = {
    add: palette.tones.green,
    del: palette.tones.red,
    same: palette.text2,
    hunk: palette.muted,
  };
  const ground: Record<DiffLine['kind'], string | undefined> = {
    add: tint(palette.tones.green, 0.12),
    del: tint(palette.tones.red, 0.12),
    same: undefined,
    hunk: palette.background,
  };
  const left = lines.length - limit;
  return (
    <View style={styles.diff}>
      {lines.slice(0, limit).map((line, index) => (
        <Text key={index} style={[styles.line, { color: color[line.kind], backgroundColor: ground[line.kind] }]}>
          {line.text || ' '}
        </Text>
      ))}
      {left > 0 ? (
        <More
          palette={palette}
          label={`Show ${Math.min(left, LINES_AT_ONCE)} more lines`}
          onPress={() => setLimit(limit + LINES_AT_ONCE)}
        />
      ) : null}
      {left <= 0 && file.cut ? <More palette={palette} label="Read the rest on GitHub" onPress={onOpen} /> : null}
    </View>
  );
}

function Files({
  files,
  moreFiles,
  palette,
  onOpen,
}: {
  files: readonly ReadFile[];
  moreFiles: boolean;
  palette: Palette;
  onOpen: () => void;
}) {
  const [opened, setOpened] = useState<string>();
  const [all, setAll] = useState(false);
  const shown = all ? files : files.slice(0, FEW_FILES);
  return (
    <View style={styles.section}>
      <GroupTitle palette={palette} title="Files" count={`${files.length}${moreFiles ? '+' : ''}`} />
      <Card palette={palette} style={styles.files}>
        {shown.map((file, index) => {
          const open = opened === file.path;
          const slash = file.path.lastIndexOf('/');
          const folder = file.path.slice(0, Math.max(0, slash));
          return (
            <View key={file.path} style={divider(palette, index)}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                accessibilityLabel={`${file.path}, ${file.status}, ${file.additions} added, ${file.deletions} removed`}
                onPress={() => setOpened(open ? undefined : file.path)}
                style={({ pressed }) => [styles.file, pressed && styles.pressed]}
              >
                <View style={styles.grow}>
                  <Label weight={600} size={15} color={palette.text}>
                    {file.path.slice(slash + 1)}
                  </Label>
                  {folder ? (
                    <Label size={13} color={palette.muted}>
                      {folder}
                    </Label>
                  ) : null}
                </View>
                {file.additions > 0 ? (
                  <Label weight={600} size={13} color={palette.tones.green}>{`+${file.additions}`}</Label>
                ) : null}
                {file.deletions > 0 ? (
                  <Label weight={600} size={13} color={palette.tones.red}>{`−${file.deletions}`}</Label>
                ) : null}
                <View style={open ? styles.turned : undefined}>
                  <Icon name="chevronRight" size={14} color={palette.muted} />
                </View>
              </Pressable>
              {open ? <Diff file={file} palette={palette} onOpen={onOpen} /> : null}
            </View>
          );
        })}
        {shown.length < files.length ? (
          <More
            palette={palette}
            label={`Show ${files.length - shown.length} more files`}
            onPress={() => setAll(true)}
          />
        ) : null}
        {shown.length === files.length && moreFiles ? (
          <More palette={palette} label="See the other files on GitHub" onPress={onOpen} />
        ) : null}
      </Card>
    </View>
  );
}

// What a person reads before a merge: the verdict and its proofs, the recordings, the description, the diff.
export default function ReadPull() {
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const relay = useRelayContext();
  const { pulls } = usePullsContext();
  const { owner, repo, number } = useLocalSearchParams<{ owner: string; repo: string; number: string }>();
  const reports = pulls.state?.reports ?? [];
  const report = reports.find((item) => item.repo === `${owner}/${repo}` && String(item.number) === number);
  const { state, retry } = useReading(`${owner}/${repo}`, number ?? '', report?.headSha);
  const [failedToOpen, setFailedToOpen] = useState<string>();
  const [firstHead, setFirstHead] = useState<string>();
  const reading = state.status === 'ready' ? state.reading : undefined;
  if (reading && firstHead === undefined) setFirstHead(reading.head);
  if (relay.state.status !== 'signedIn') return <Redirect href="/" />;

  const url = report?.url ?? `https://github.com/${owner}/${repo}/pull/${number}`;
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const track = (opening: Promise<unknown>, link: string) =>
    void opening.then(
      () => setFailedToOpen(undefined),
      () => setFailedToOpen(link),
    );
  const openGitHub = (path = '') => track(Linking.openURL(url + path), url + path);
  // An attachment of a private repository needs the GitHub session, and the browser of the phone has it.
  const openMedia = (link: MediaLink) =>
    track(
      link.url.startsWith('https://github.com/') ? Linking.openURL(link.url) : WebBrowser.openBrowserAsync(link.url),
      link.url,
    );

  let notice: string | undefined;
  if (report && reading && headsDiffer(report, reading))
    notice = 'A new commit came, and boo does not have all of it yet. You can merge when it does.';
  else if (reading && reading.head !== firstHead)
    notice = 'A new commit came while you were reading. This is the new change.';

  let body: ReactNode;
  if (state.status === 'loading')
    body = (
      <View accessible accessibilityLabel="Reading the change" style={styles.waiting}>
        <ActivityIndicator color={palette.accent} />
        <Label size={14} color={palette.muted}>
          Reading the change
        </Label>
      </View>
    );
  else if (state.status === 'failed')
    body = (
      <View accessibilityRole="alert" style={styles.waiting}>
        <Label size={15} color={palette.text} lines={4} style={styles.centered}>
          {state.message}
        </Label>
        <More palette={palette} label="Try again" onPress={retry} />
        <More palette={palette} label="Read it on GitHub" onPress={() => openGitHub('/files')} />
      </View>
    );
  else
    body = (
      <>
        {notice ? (
          <Notice palette={palette} icon="warn">
            <Label size={14} color={palette.noticeText} lines={3}>
              {notice}
            </Label>
          </Notice>
        ) : null}
        <Media media={sortedMedia(state.reading.media)} palette={palette} onOpen={openMedia} />
        <Description body={state.reading.body} palette={palette} />
        <Files
          files={state.reading.files}
          moreFiles={state.reading.moreFiles}
          palette={palette}
          onOpen={() => openGitHub('/files')}
        />
      </>
    );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={8} style={styles.icon}>
          <Icon name="chevronLeft" size={22} color={palette.accent} />
        </Pressable>
        <Label weight={700} size={18} color={palette.text} style={styles.grow}>
          {`Read ${repo}#${number}`}
        </Label>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open on GitHub"
          onPress={() => openGitHub()}
          style={styles.icon}
        >
          <Icon name="external" size={20} color={palette.accent} strokeWidth={1.9} />
        </Pressable>
      </View>
      <ScrollView
        style={styles.grow}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 20 }]}
        showsVerticalScrollIndicator={false}
      >
        {report ? (
          <>
            <Label weight={600} size={20} color={palette.text} lines={3} style={styles.title}>
              {report.title || 'No title'}
            </Label>
            <VerdictCard
              verdict={verdictOf(report, reports, reading)}
              note={reading && reviewNote(reading.body)}
              palette={palette}
            />
          </>
        ) : null}
        {body}
        {failedToOpen ? (
          <Label size={13} color={palette.tones.red} lines={3}>
            {`The phone could not open ${failedToOpen}.`}
          </Label>
        ) : null}
      </ScrollView>
      {report?.state === 'ready to merge' && reading && !headsDiffer(report, reading) ? (
        <View
          style={[
            styles.bar,
            {
              paddingBottom: Math.max(insets.bottom, 12),
              backgroundColor: palette.bar,
              borderTopColor: palette.barLine,
            },
          ]}
        >
          <BigButton
            label={`Merge ${shortName(report)}`}
            onPress={() =>
              router.push({
                pathname: '/merge/[owner]/[repo]/[number]',
                params: { owner: owner!, repo: repo!, number: number!, sha: reading.head },
              })
            }
            bg={palette.accent}
            fg={palette.onAccent}
            size={16}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, paddingBottom: 6 },
  icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  content: { paddingHorizontal: 16, paddingTop: 2, gap: 18 },
  title: { lineHeight: 25 },
  section: { gap: 7 },
  verdict: { padding: 16, gap: 10 },
  verdictHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 2 },
  score: { alignItems: 'flex-end', gap: 5 },
  proof: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  note: { lineHeight: 20, paddingTop: 2 },
  media: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  description: { paddingVertical: 14, paddingHorizontal: 16, gap: 10 },
  heading: { paddingTop: 4 },
  prose: { lineHeight: 22 },
  item: { flexDirection: 'row', gap: 10 },
  bullet: { width: 5, height: 5, borderRadius: 3, marginTop: 9 },
  code: { fontFamily: MONO, fontSize: 12, lineHeight: 17, padding: 10, borderRadius: 8, overflow: 'hidden' },
  files: { overflow: 'hidden' },
  file: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  turned: { transform: [{ rotate: '90deg' }] },
  diff: { paddingBottom: 6 },
  line: { fontFamily: MONO, fontSize: 12, lineHeight: 18, paddingHorizontal: 14 },
  noPatch: { paddingHorizontal: 14, paddingBottom: 6 },
  more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  waiting: { alignItems: 'center', gap: 12, paddingVertical: 32 },
  centered: { textAlign: 'center' },
  bar: { flexDirection: 'row', paddingTop: 10, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth * 2 },
});
