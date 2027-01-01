import { Asset } from 'expo-asset';
import type { Skin, World } from '../skins';
import { cyberpunk } from './cyberpunk';
import { haunted } from './haunted';
import { japan } from './japan';
import { medieval } from './medieval';
import type { Picture } from './engine/painter';
import type { Realm } from './engine/realm';

interface Files {
  atlas: number;
  sky: number;
  walls: number;
}

/* eslint-disable @typescript-eslint/no-require-imports -- Metro finds a picture only from a `require`. */
const REALMS: Record<World, { realm: Realm; files: Files }> = {
  haunted: {
    realm: haunted,
    files: {
      atlas: require('../../../../assets/realms/haunted/atlas.png') as number,
      sky: require('../../../../assets/realms/haunted/sky.png') as number,
      walls: require('../../../../assets/realms/haunted/walls.jpg') as number,
    },
  },
  medieval: {
    realm: medieval,
    files: {
      atlas: require('../../../../assets/realms/medieval/atlas.png') as number,
      sky: require('../../../../assets/realms/medieval/sky.png') as number,
      walls: require('../../../../assets/realms/medieval/walls.jpg') as number,
    },
  },
  japan: {
    realm: japan,
    files: {
      atlas: require('../../../../assets/realms/japan/atlas.png') as number,
      sky: require('../../../../assets/realms/japan/sky.png') as number,
      walls: require('../../../../assets/realms/japan/walls.jpg') as number,
    },
  },
  cyberpunk: {
    realm: cyberpunk,
    files: {
      atlas: require('../../../../assets/realms/cyberpunk/atlas.png') as number,
      sky: require('../../../../assets/realms/cyberpunk/sky.png') as number,
      walls: require('../../../../assets/realms/cyberpunk/walls.jpg') as number,
    },
  },
};

/** The painted world of a skin. The plain cubes have none. */
export const realmOf = (skin: Skin): Realm | undefined => (skin === 'plain' ? undefined : REALMS[skin].realm);

async function load(file: number): Promise<Picture> {
  const asset = await Asset.fromModule(file).downloadAsync();
  return { localUri: asset.localUri ?? asset.uri, width: asset.width ?? 1, height: asset.height ?? 1 };
}

export async function loadRealm(world: World): Promise<Record<keyof Files, Picture>> {
  const { files } = REALMS[world];
  const [atlas, sky, walls] = await Promise.all([load(files.atlas), load(files.sky), load(files.walls)]);
  return { atlas, sky, walls };
}
