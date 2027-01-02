import { blocksOf, reviewNote, type Block, type MediaLink, type PullReading } from '@sakuga-software/boo-core/reading';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scoreTone } from '../detail/detail';
import { usePullsContext } from '../state/pulls-context';
import { FileHeader, MONO, PieceView } from './file-view';
import { MediaView } from './media-view';
import { More } from './more';
import { headsDiffer, verdictOf, type Verdict } from './reading';
import { piecesOf, sectionsOf, type FileSection, type Piece } from './sections';
import { shortName } from '../list/triage';
import { useReading } from './use-reading';
import { useRelayContext } from '@/features/relay/relay-context';
import { Icon } from '@/ui/icon';
import { BigButton, Card, GroupTitle, Label, Notice, Pips } from '@/ui/kit';
import type { Palette } from '@/ui/theme';
import { usePalette } from '@/ui/use-palette';

// The files must not be far under the description.
const FEW_BLOCKS = 4;
/** The height of the name of a file, with some room. */
const NAME_HEIGHT = 56;
const NO_FILES: PullReading['files'] = [];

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
          <Label size={14} color={palette.text} lines={5} style={styles.grow}>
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

function FilesTitle({ title, palette }: { title: FileSection['title']; palette: Palette }) {
  if (!title) return null;
  return (
    <View style={styles.filesTitle}>
      <GroupTitle palette={palette} title={title.text} count={String(title.count)} />
    </View>
  );
}

// What a person reads before a merge: the verdict and its proofs, the recordings, the description, the diff.
export function ReadScreen() {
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

  const files = reading?.files ?? NO_FILES;
  const pieces = useMemo(() => new Map(files.map((file) => [file.path, piecesOf(file)])), [files]);
  // The files that the person folded, or opened if they started folded.
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const sections = useMemo(() => sectionsOf(files, pieces, toggled), [files, pieces, toggled]);
  const list = useRef<SectionList<Piece, FileSection>>(null);
  const [headerEnd, setHeaderEnd] = useState(0);
  const fold = useCallback(
    (path: string, y: number) => {
      const sectionIndex = sections.findIndex(({ key }) => key === path);
      // The name of a file that scrolls is at the top, far under its place. The list goes back to this place first, or it
      // would show other files after the fold. It does not know the place of a name, only the one of the first lines.
      if (!sections[sectionIndex]?.folded && y <= headerEnd + NAME_HEIGHT)
        list.current?.scrollToLocation({ sectionIndex, itemIndex: 1, animated: false });
      setToggled((before) => {
        const next = new Set(before);
        if (!next.delete(path)) next.add(path);
        return next;
      });
    },
    [headerEnd, sections],
  );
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
        <MediaView media={state.reading.media} palette={palette} onOpen={openMedia} />
        <Description body={state.reading.body} palette={palette} />
        {state.reading.files.length === 0 ? (
          <Label size={14} color={palette.muted}>
            No file changes.
          </Label>
        ) : null}
      </>
    );

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <View
        onLayout={({ nativeEvent }) => setHeaderEnd(nativeEvent.layout.height)}
        style={[styles.header, { paddingTop: insets.top + 4 }]}
      >
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={back} hitSlop={8} style={styles.icon}>
          <Icon name="chevronLeft" size={22} color={palette.accent} />
        </Pressable>
        <View accessible accessibilityRole="header" accessibilityLabel={`Read ${repo} ${number}`} style={styles.name}>
          <Label weight={700} size={18} color={palette.text} style={styles.shrink}>
            {`Read ${repo}`}
          </Label>
          <Label weight={700} size={18} color={palette.text}>{`#${number}`}</Label>
        </View>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Open on GitHub"
          onPress={() => openGitHub()}
          style={styles.icon}
        >
          <Icon name="external" size={20} color={palette.accent} strokeWidth={1.9} />
        </Pressable>
      </View>
      <SectionList
        ref={list}
        sections={sections}
        keyExtractor={({ key }) => key}
        stickySectionHeadersEnabled
        initialNumToRender={6}
        maxToRenderPerBatch={4}
        windowSize={7}
        // The place of a name that the person never scrolled to is not known: the list stays where it is.
        onScrollToIndexFailed={() => {}}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: insets.bottom + 20 }}
        ListHeaderComponent={
          <>
            <View style={styles.content}>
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
            </View>
            <FilesTitle title={sections[0]?.title} palette={palette} />
          </>
        }
        renderSectionHeader={({ section }) => <FileHeader section={section} palette={palette} onPress={fold} />}
        renderItem={({ item }) => <PieceView piece={item} palette={palette} onOpen={() => openGitHub('/files')} />}
        renderSectionFooter={({ section }) => (
          <FilesTitle title={sections[sections.indexOf(section) + 1]?.title} palette={palette} />
        )}
        ListFooterComponent={
          reading?.moreFiles ? (
            <View style={styles.more}>
              <Label size={14} color={palette.muted} lines={3} style={styles.centered}>
                {`The relay gives the first ${files.length} files. GitHub has more.`}
              </Label>
              <More palette={palette} label="See the other files on GitHub" onPress={() => openGitHub('/files')} />
            </View>
          ) : null
        }
      />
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
  name: { flex: 1, minWidth: 0, flexDirection: 'row' },
  shrink: { flexShrink: 1 },
  filesTitle: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 8 },
  more: { paddingTop: 16, paddingHorizontal: 16 },
  pressed: { opacity: 0.6 },
  content: { paddingHorizontal: 16, paddingTop: 2, gap: 18 },
  title: { lineHeight: 25 },
  section: { gap: 7 },
  verdict: { padding: 16, gap: 10 },
  verdictHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 2 },
  score: { alignItems: 'flex-end', gap: 5 },
  proof: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  note: { lineHeight: 20, paddingTop: 2 },
  description: { paddingVertical: 14, paddingHorizontal: 16, gap: 10 },
  heading: { paddingTop: 4 },
  prose: { lineHeight: 22 },
  item: { flexDirection: 'row', gap: 10 },
  bullet: { width: 5, height: 5, borderRadius: 3, marginTop: 9 },
  code: { fontFamily: MONO, fontSize: 12, lineHeight: 17, padding: 10, borderRadius: 8, overflow: 'hidden' },
  waiting: { alignItems: 'center', gap: 12, paddingVertical: 32 },
  centered: { textAlign: 'center' },
  bar: { flexDirection: 'row', paddingTop: 10, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth * 2 },
});
