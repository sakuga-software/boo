import type { MediaLink } from '@sakuga-software/boo-core/reading';
import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { sortedMedia } from './reading';
import { Icon } from '@/ui/icon';
import { GroupTitle, Label } from '@/ui/kit';
import { well, type Palette } from '@/ui/theme';

const ICONS = { video: 'play', image: 'image', file: 'file' } as const;
const WORDS = { video: 'Recording', image: 'Picture', file: 'File' } as const;
const MARGIN = 16;

function Tile({
  link,
  width,
  palette,
  onPress,
}: {
  link: MediaLink;
  width: number;
  palette: Palette;
  onPress: () => void;
}) {
  // A picture of a private repository needs the GitHub session, which only the browser of the phone has.
  const [failed, setFailed] = useState(false);
  const isShown = link.kind === 'image' && !failed;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${WORDS[link.kind]}: ${link.name}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        { width, backgroundColor: palette.surface, boxShadow: palette.cardShadow },
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.picture, { backgroundColor: well(palette, palette.accent) }]}>
        {isShown ? (
          <Image
            source={{ uri: link.url }}
            resizeMode="contain"
            onError={() => setFailed(true)}
            style={StyleSheet.absoluteFill}
          />
        ) : (
          <View style={[styles.round, { backgroundColor: palette.accent }]}>
            <Icon name={ICONS[link.kind]} size={24} color={palette.onAccent} strokeWidth={2.2} />
          </View>
        )}
      </View>
      <Label weight={600} size={14} color={palette.text} style={styles.name}>
        {link.name}
      </Label>
    </Pressable>
  );
}

/** The recordings and the pictures of a change, side by side. */
export function MediaView({
  media,
  palette,
  onOpen,
}: {
  media: readonly MediaLink[];
  palette: Palette;
  onOpen: (link: MediaLink) => void;
}) {
  const { width } = useWindowDimensions();
  if (media.length === 0) return null;
  const full = width - MARGIN * 2;
  return (
    <View style={styles.section}>
      <GroupTitle palette={palette} title="See it" count={String(media.length)} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.strip}
        contentContainerStyle={styles.tiles}
      >
        {sortedMedia(media).map((link) => (
          <Tile
            key={link.url}
            link={link}
            // The next tile shows its edge: there is more to see.
            width={media.length === 1 ? full : full * 0.78}
            palette={palette}
            onPress={() => onOpen(link)}
          />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 7 },
  strip: { marginHorizontal: -MARGIN },
  tiles: { paddingHorizontal: MARGIN, gap: 10 },
  tile: { borderRadius: 14, overflow: 'hidden' },
  picture: { height: 176, alignItems: 'center', justifyContent: 'center' },
  round: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  name: { paddingHorizontal: 12, paddingVertical: 11 },
  pressed: { opacity: 0.6 },
});
