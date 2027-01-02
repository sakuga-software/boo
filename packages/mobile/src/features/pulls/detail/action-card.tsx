import { StyleSheet, View } from 'react-native';
import type { Progress } from '../state/actions';
import { Card, Label, Pill, Well } from '@/ui/kit';
import { tint, type Palette } from '@/ui/theme';

/** An action that the person started: what it does now, or how it ended. */
export function ActionCard({
  progress,
  palette,
  onGitHub,
}: {
  progress: Progress;
  palette: Palette;
  onGitHub: () => void;
}) {
  const color = palette.tones[progress.tone];
  return (
    <Card palette={palette}>
      <View style={styles.row}>
        <Well palette={palette} icon={progress.icon} color={color} />
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityRole={progress.tone === 'red' ? 'alert' : 'text'}
          style={styles.words}
        >
          <Label weight={600} size={14} color={palette.text} lines={2}>
            {progress.title}
          </Label>
          {progress.detail ? (
            <Label size={13} color={palette.muted} lines={4}>
              {progress.detail}
            </Label>
          ) : null}
        </View>
        {progress.github ? (
          <Pill
            label="GitHub"
            icon="external"
            accessibilityLabel={`Open on GitHub: ${progress.title}`}
            onPress={onGitHub}
            bg={tint(palette.accent, palette.scheme === 'dark' ? 0.16 : 0.1)}
            fg={palette.accentText}
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingLeft: 12,
    paddingRight: 8,
  },
  words: { flex: 1, minWidth: 0, gap: 1 },
});
