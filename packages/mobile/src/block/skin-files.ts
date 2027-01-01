import { Asset } from 'expo-asset';
import type { ImageSourcePropType } from 'react-native';
import atlases from './atlases.json';
import type { Atlas } from './mesh';
import type { Theme } from './skins';

/* eslint-disable @typescript-eslint/no-require-imports -- Metro finds a picture only from a `require`. */
const FILES: Record<Theme, { atlas: number; sky: number }> = {
  haunted: {
    atlas: require('../../assets/skins/haunted.png') as number,
    sky: require('../../assets/skins/haunted-sky.jpg') as number,
  },
  medieval: {
    atlas: require('../../assets/skins/medieval.png') as number,
    sky: require('../../assets/skins/medieval-sky.jpg') as number,
  },
  japan: {
    atlas: require('../../assets/skins/japan.png') as number,
    sky: require('../../assets/skins/japan-sky.jpg') as number,
  },
  cyberpunk: {
    atlas: require('../../assets/skins/cyberpunk.png') as number,
    sky: require('../../assets/skins/cyberpunk-sky.jpg') as number,
  },
};

export const skyOf = (skin: Theme): ImageSourcePropType => FILES[skin].sky;
export const atlasOf = (skin: Theme): Atlas => atlases[skin];

/** The picture of a skin, as the graphics chip reads it. */
export async function loadAtlas(skin: Theme): Promise<{ localUri: string; width: number; height: number }> {
  const asset = await Asset.fromModule(FILES[skin].atlas).downloadAsync();
  return { localUri: asset.localUri ?? asset.uri, width: asset.width ?? 1024, height: asset.height ?? 1024 };
}
