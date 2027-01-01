import { Asset } from 'expo-asset';
import type { Skin } from '../skins';
import { japan } from './japan';
import type { Picture } from './engine/painter';
import type { Realm } from './engine/realm';

interface Files {
  atlas: number;
  sky: number;
  walls: number;
}

/* eslint-disable @typescript-eslint/no-require-imports -- Metro finds a picture only from a `require`. */
const REALMS: Partial<Record<Skin, { realm: Realm; files: Files }>> = {
  japan: {
    realm: japan,
    files: {
      atlas: require('../../../../assets/realms/japan/atlas.png') as number,
      sky: require('../../../../assets/realms/japan/sky.png') as number,
      walls: require('../../../../assets/realms/japan/walls.jpg') as number,
    },
  },
};

/** The painted world of a skin. Undefined: the skin has only a picture on its cubes, or nothing. */
export const realmOf = (skin: Skin): Realm | undefined => REALMS[skin]?.realm;

async function load(file: number): Promise<Picture> {
  const asset = await Asset.fromModule(file).downloadAsync();
  return { localUri: asset.localUri ?? asset.uri, width: asset.width ?? 1, height: asset.height ?? 1 };
}

export async function loadRealm(skin: Skin): Promise<Record<keyof Files, Picture> | undefined> {
  const files = REALMS[skin]?.files;
  if (!files) return undefined;
  const [atlas, sky, walls] = await Promise.all([load(files.atlas), load(files.sky), load(files.walls)]);
  return { atlas, sky, walls };
}
