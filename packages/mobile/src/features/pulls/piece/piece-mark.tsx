import { StyleSheet, View } from 'react-native';
import { PieceView, type PieceShape } from './piece-view';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import type { Palette } from '@/ui/theme';

/** The piece of a row, with its state as an icon: the color alone is not a sign for each person. */
export function PieceMark({
  piece,
  icon,
  color,
  palette,
  size = 42,
}: {
  piece: PieceShape;
  icon?: IconName;
  color?: string;
  palette: Palette;
  size?: number;
}) {
  return (
    <View style={{ width: size, height: size }}>
      <PieceView {...piece} size={size} palette={palette} />
      {icon ? (
        <View style={[styles.badge, { backgroundColor: color, boxShadow: `0 0 0 2px ${palette.surface}` }]}>
          <Icon name={icon} size={11} color={palette.surface} strokeWidth={3.4} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
