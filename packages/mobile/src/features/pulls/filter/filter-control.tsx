import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { choiceWords } from './filter';
import { useRepoFilter } from './filter-context';
import { Icon } from '@/ui/icon';
import { Label } from '@/ui/kit';
import type { Palette } from '@/ui/theme';

const pulls = (count: number) => `${count} pull request${count === 1 ? '' : 's'}`;

/** The button that opens the choice of the repositories. With one repository there is no choice, so no button. */
export function FilterButton({ palette }: { palette: Palette }) {
  const router = useRouter();
  const { choice, rows } = useRepoFilter();
  if (choice.length > 0 || rows.length < 2) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Filter by repository"
      onPress={() => router.push('/repositories')}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: palette.surface, boxShadow: palette.cardShadow },
        pressed && styles.pressed,
      ]}
    >
      <Icon name="filter" size={20} color={palette.accent} strokeWidth={1.9} />
    </Pressable>
  );
}

/**
 * The repositories that show, when the filter is on, with one tap to remove it. The red count is what needs the person
 * in the repositories that do not show.
 */
export function FilterPill({ palette }: { palette: Palette }) {
  const router = useRouter();
  const { choice, rows, hidden, clear } = useRepoFilter();
  if (choice.length === 0) return null;
  const { name, more } = choiceWords(choice, rows);
  const open = () => router.push('/repositories');
  const names = rows.filter(({ repo }) => choice.includes(repo)).map(({ label }) => label);
  return (
    <View style={styles.on}>
      <View style={[styles.pill, { backgroundColor: palette.accent }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Only ${names.join(', ')}`}
          accessibilityHint="Changes the repositories that show"
          onPress={open}
          style={({ pressed }) => [styles.names, pressed && styles.pressed]}
        >
          <Icon name="filter" size={15} color={palette.onAccent} strokeWidth={2.4} />
          <Label weight={700} size={14} color={palette.onAccent} style={styles.shrink}>
            {name}
          </Label>
          {more ? (
            <Label weight={700} size={14} color={palette.onAccent}>
              {more}
            </Label>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show every repository"
          onPress={clear}
          style={({ pressed }) => [styles.clear, pressed && styles.pressed]}
        >
          <Icon name="x" size={15} color={palette.onAccent} strokeWidth={2.8} />
        </Pressable>
      </View>
      {hidden > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${pulls(hidden)} need${hidden === 1 ? 's' : ''} you in the other repositories`}
          onPress={open}
          style={({ pressed }) => [styles.hidden, pressed && styles.pressed]}
        >
          <View style={[styles.sign, { backgroundColor: palette.tones.red }]}>
            <Icon name="eyeOff" size={14} color={palette.surface} strokeWidth={2.4} />
            <Label weight={700} size={13} color={palette.surface}>
              {String(hidden)}
            </Label>
          </View>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  on: {
    flexShrink: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  pill: {
    flexShrink: 1,
    minWidth: 0,
    height: 44,
    borderRadius: 22,
    flexDirection: 'row',
    alignItems: 'center',
  },
  names: {
    flexShrink: 1,
    minWidth: 0,
    height: 44,
    paddingLeft: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  clear: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hidden: {
    height: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sign: {
    height: 26,
    borderRadius: 13,
    paddingHorizontal: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  shrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
});
