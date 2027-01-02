import { StyleSheet, View } from 'react-native';
import { PieceView, type PieceShape } from './piece-view';
import type { Palette } from '@/ui/theme';

/** Some pieces side by side: what a day gave. Hidden from the screen reader, because a count is beside it. */
export function PieceShelf({
  pieces,
  size,
  max,
  palette,
}: {
  pieces: readonly (PieceShape & { key: string })[];
  size: number;
  max: number;
  palette: Palette;
}) {
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.shelf}>
      {pieces.slice(0, max).map(({ key, ...piece }) => (
        <PieceView key={key} {...piece} size={size} palette={palette} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ shelf: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 } });
