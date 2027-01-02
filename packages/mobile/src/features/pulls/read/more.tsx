import { Pressable, StyleSheet } from 'react-native';
import { Label } from '@/ui/kit';
import type { Palette } from '@/ui/theme';

/** A button in words that shows more of a list, or opens it somewhere else. */
export function More({ palette, label, onPress }: { palette: Palette; label: string; onPress: () => void }) {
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

const styles = StyleSheet.create({
  more: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
