import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { RepoRow } from './filter';
import { useRepoFilter } from './filter-context';
import { Icon } from '@/ui/icon';
import { BigButton, Card, divider, Label } from '@/ui/kit';
import type { Palette } from '@/ui/theme';
import { usePalette } from '@/ui/use-palette';

function Row({
  label,
  spoken,
  on,
  row,
  index,
  palette,
  onPress,
}: {
  label: string;
  spoken: string;
  on: boolean;
  /** Undefined: the row of every repository. */
  row?: RepoRow;
  index: number;
  palette: Palette;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={spoken}
      onPress={onPress}
      style={({ pressed }) => [styles.row, divider(palette, index), pressed && styles.pressed]}
    >
      <View
        style={[
          styles.box,
          on
            ? { backgroundColor: palette.accent, borderColor: palette.accent }
            : { borderColor: palette.muted, backgroundColor: 'transparent' },
        ]}
      >
        {on ? <Icon name="check" size={14} color={palette.onAccent} strokeWidth={3.4} /> : null}
      </View>
      <Label weight={on ? 700 : 500} size={16} color={palette.text} lines={4} style={styles.grow}>
        {label}
      </Label>
      {row && row.needs > 0 ? (
        <View style={styles.count}>
          <Icon name="warn" size={14} color={palette.tones.red} strokeWidth={2.4} />
          <Label weight={700} size={14} color={palette.tones.red}>
            {String(row.needs)}
          </Label>
        </View>
      ) : null}
      {row && row.ready > 0 ? (
        <View style={styles.count}>
          <Icon name="check" size={14} color={palette.tones.green} strokeWidth={2.8} />
          <Label weight={700} size={14} color={palette.tones.green}>
            {String(row.ready)}
          </Label>
        </View>
      ) : null}
      {row ? (
        <Label size={14} color={palette.muted} style={styles.open}>
          {String(row.open)}
        </Label>
      ) : null}
    </Pressable>
  );
}

const spokenRow = ({ repo, open, needs, ready }: RepoRow) =>
  [repo, `${open} open`, needs > 0 && `${needs} need you`, ready > 0 && `${ready} ready to merge`]
    .filter(Boolean)
    .join(', ');

/** The sheet where the person chooses the repositories. Each tap changes the screens under it at once. */
export function RepositoriesScreen() {
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { choice, rows, toggle, clear } = useRepoFilter();
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  return (
    <View style={styles.screen}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={close}
        style={[StyleSheet.absoluteFill, { backgroundColor: palette.overlay }]}
      />
      <View
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            backgroundColor: palette.background,
            paddingBottom: Math.max(insets.bottom, 16),
          },
        ]}
      >
        <View style={[styles.grabber, { backgroundColor: palette.grabber }]} />
        <Label weight={700} size={20} color={palette.text} style={styles.title}>
          Repositories
        </Label>
        <ScrollView bounces={false} style={styles.list} contentContainerStyle={styles.rows}>
          <Card palette={palette}>
            <Row
              label="All"
              spoken="Every repository"
              on={choice.length === 0}
              index={0}
              palette={palette}
              onPress={clear}
            />
            {rows.map((row, index) => (
              <Row
                key={row.repo}
                label={row.label}
                spoken={spokenRow(row)}
                on={choice.includes(row.repo)}
                row={row}
                index={index + 1}
                palette={palette}
                onPress={() => toggle(row.repo)}
              />
            ))}
          </Card>
        </ScrollView>
        <View style={styles.foot}>
          <BigButton label="Done" onPress={close} bg={palette.accent} fg={palette.onAccent} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '80%',
    paddingTop: 6,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    boxShadow: '0 -12px 40px rgba(10,6,20,0.3)',
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 3,
    marginBottom: 14,
  },
  title: { paddingHorizontal: 18, paddingBottom: 10 },
  list: { flexGrow: 0, flexShrink: 1 },
  rows: { paddingHorizontal: 16, paddingBottom: 12 },
  row: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  box: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  count: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  open: { minWidth: 20, textAlign: 'right' },
  foot: { flexDirection: 'row', paddingHorizontal: 16 },
  grow: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
});
