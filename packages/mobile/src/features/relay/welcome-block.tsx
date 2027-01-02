import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { BlockView, PIECE_COLORS } from '@/features/block/home/block-view';
import type { Family } from '@/features/block/world/shape';
import type { Item, Kind } from '@/features/block/world/world';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Label } from '@/ui/kit';
import { usePalette } from '@/ui/use-palette';

/** An example of a block. The merges come first: they are its base. */
const PIECES: readonly (readonly [kind: Kind, family: Family, lines: number])[] = [
  ['merged', 'slab', 700],
  ['merged', 'brick', 1_200],
  ['merged', 'twist', 300],
  ['merged', 'branch', 600],
  ['merged', 'hook', 280],
  ['progress', 'twist', 1_300],
  ['progress', 'branch', 400],
  ['draft', 'comb', 120],
  ['progress', 'hook', 700],
  ['progress', 'slab', 260],
  ['needs', 'hook', 520],
  ['progress', 'branch', 900],
  ['ready', 'branch', 300],
  ['needs', 'free', 110],
  ['ready', 'hook', 140],
];

const ITEMS: readonly Item[] = PIECES.map(([kind, family, lines], index) => ({
  key: `example/boo#${index + 1}`,
  kind,
  family,
  lines,
  seed: index + 1,
  ...(kind === 'needs' && { glyph: index % 2 === 0 ? ('cross' as const) : ('warn' as const) }),
  ...(kind === 'ready' && { glyph: 'check' as const }),
}));

const LEGEND: readonly { kind: Kind; icon: IconName; words: string }[] = [
  { kind: 'needs', icon: 'warn', words: 'needs you' },
  { kind: 'ready', icon: 'check', words: 'ready' },
  { kind: 'progress', icon: 'reviewing', words: 'in progress' },
  { kind: 'merged', icon: 'merged', words: 'merged' },
];

const nothing = () => {};

/** What boo shows, before a person has any pull request in it: a block that the finger can turn, and its colors. */
export function WelcomeBlock({ onHold }: { onHold: (held: boolean) => void }) {
  const palette = usePalette();
  const window = useWindowDimensions();
  const [now] = useState(() => new Date());
  const colors = PIECE_COLORS[palette.scheme];
  return (
    <View style={styles.block}>
      <BlockView
        items={ITEMS}
        saved={undefined}
        partial={false}
        onRest={nothing}
        width={window.width}
        height={Math.round(Math.max(220, Math.min(380, window.height * 0.4)))}
        palette={palette}
        onOpen={nothing}
        focus={undefined}
        onHold={onHold}
        arrangement={0}
        skin="plain"
        now={now}
        inset={0}
        isSeen
        label="An example of a block: each piece is a pull request, and the pieces that need you stick out."
      />
      <View style={styles.legend}>
        {LEGEND.map(({ kind, icon, words }) => (
          <View key={kind} style={styles.word}>
            <View style={[styles.swatch, { backgroundColor: colors[kind] }]}>
              <Icon name={icon} size={11} color={kind === 'ready' ? '#120F18' : '#FFFFFF'} strokeWidth={3.2} />
            </View>
            <Label weight={500} size={13} color={palette.text2}>
              {words}
            </Label>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { alignItems: 'center', gap: 12 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 14, rowGap: 6 },
  word: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 18, height: 18, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
});
