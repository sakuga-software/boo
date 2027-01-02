import { memo, useRef } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { changeGround, INK_COLORS } from './code-colors';
import type { DiffRow } from './diff';
import { spansOf, type Span } from './highlight';
import { languageOf } from './languages';
import { More } from './more';
import type { FileSection, Piece } from './sections';
import { font } from '@/ui/fonts';
import { Icon } from '@/ui/icon';
import { Label } from '@/ui/kit';
import type { Palette } from '@/ui/theme';

export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
/** A larger code has some letters on a line only. */
const MAX_SCALE = 1.5;
const MARKS = { add: '+', del: '−' } as const;
const WORDS = { add: 'Added: ', del: 'Removed: ' } as const;

/** The name of a file. It stays at the top while its diff scrolls. A tap folds the file, or opens it. */
export const FileHeader = memo(function FileHeader({
  section: { file, risk, made, folded },
  palette,
  onPress,
}: {
  section: FileSection;
  palette: Palette;
  /** `top`: where the name is on the screen. */
  onPress: (path: string, top: number) => void;
}) {
  const name = useRef<View>(null);
  const slash = file.path.lastIndexOf('/');
  const folder = file.path.slice(0, Math.max(0, slash));
  const word = risk ?? made;
  return (
    <Pressable
      ref={name}
      accessibilityRole="header"
      accessibilityState={{ expanded: !folded }}
      accessibilityLabel={[word, file.path, file.status, `${file.additions} added`, `${file.deletions} removed`]
        .filter(Boolean)
        .join(', ')}
      accessibilityHint={folded ? 'Opens the file' : 'Folds the file'}
      onPress={() => name.current?.measureInWindow((_, top) => onPress(file.path, top))}
      style={[styles.header, { backgroundColor: palette.surface2, borderColor: palette.barLine }]}
    >
      <View style={folded ? undefined : styles.turned}>
        <Icon name="chevronRight" size={14} color={palette.muted} strokeWidth={2.6} />
      </View>
      <View style={styles.grow}>
        <Label weight={700} size={14} color={palette.text}>
          {file.path.slice(slash + 1)}
        </Label>
        {folder || word ? (
          <View style={styles.where}>
            {word ? (
              <Label weight={700} size={12} color={risk ? palette.tones.yellow : palette.text2}>
                {word}
              </Label>
            ) : null}
            {folder ? (
              // The end of a path says more than its start.
              <Text
                numberOfLines={1}
                ellipsizeMode="head"
                style={[font(400, 12), styles.folder, { color: palette.muted }]}
              >
                {folder}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
      {file.additions > 0 ? (
        <Label weight={600} size={13} color={palette.tones.green}>{`+${file.additions}`}</Label>
      ) : null}
      {file.deletions > 0 ? (
        <Label weight={600} size={13} color={palette.tones.red}>{`−${file.deletions}`}</Label>
      ) : null}
    </Pressable>
  );
});

function Line({ row, spans, palette }: { row: DiffRow; spans: readonly Span[]; palette: Palette }) {
  const { kind, text } = row;
  if (kind === 'hunk')
    return (
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_SCALE}
        style={[styles.code, styles.hunk, { color: palette.muted, backgroundColor: palette.background }]}
      >
        {text || '…'}
      </Text>
    );
  const change = kind === 'same' ? undefined : kind;
  const tone = change && palette.tones[change === 'add' ? 'green' : 'red'];
  const inks = INK_COLORS[palette.scheme];
  return (
    <View
      accessible
      accessibilityLabel={`${change ? WORDS[change] : ''}${text.trim() || 'empty line'}`}
      style={[
        styles.line,
        { borderLeftColor: tone ?? 'transparent', backgroundColor: change && changeGround(palette, change, 'line') },
      ]}
    >
      <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.code, styles.mark, { color: tone }]}>
        {change ? MARKS[change] : ''}
      </Text>
      <Text maxFontSizeMultiplier={MAX_SCALE} style={[styles.code, styles.text, { color: palette.text }]}>
        {spans.length === 0 ? ' ' : null}
        {spans.map(({ text: part, ink, changed }, index) =>
          ink || changed ? (
            <Text
              key={index}
              style={{
                ...(ink && { color: inks[ink] }),
                ...(changed && change && { backgroundColor: changeGround(palette, change, 'part') }),
              }}
            >
              {part}
            </Text>
          ) : (
            part
          ),
        )}
      </Text>
    </View>
  );
}

/** Some lines of a diff. The list makes it, and so colors it, only when it comes near the screen. */
export const PieceView = memo(function PieceView({
  piece,
  palette,
  onOpen,
}: {
  piece: Piece;
  palette: Palette;
  onOpen: () => void;
}) {
  if ('note' in piece)
    return (
      <View style={[styles.note, { backgroundColor: palette.surface }]}>
        <Label size={14} color={palette.muted} lines={3} style={styles.centered}>
          {piece.note}
        </Label>
        <More palette={palette} label="Open on GitHub" onPress={onOpen} />
      </View>
    );
  const spans = spansOf(piece.rows, languageOf(piece.path));
  return (
    <View style={{ backgroundColor: palette.surface }}>
      {piece.rows.map((row, index) => (
        <Line key={index} row={row} spans={spans[index]!} palette={palette} />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  turned: { transform: [{ rotate: '90deg' }] },
  grow: { flex: 1, minWidth: 0 },
  where: { flexDirection: 'row', gap: 6 },
  folder: { flexShrink: 1 },
  code: { fontFamily: MONO, fontSize: 12, lineHeight: 18 },
  hunk: { paddingHorizontal: 21, paddingVertical: 4 },
  line: { flexDirection: 'row', borderLeftWidth: 3, paddingRight: 8 },
  mark: { minWidth: 18, textAlign: 'center' },
  text: { flex: 1, minWidth: 0 },
  note: { paddingTop: 12, paddingHorizontal: 16 },
  centered: { textAlign: 'center' },
});
