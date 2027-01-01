import { File, Paths } from 'expo-file-system';
import { useState } from 'react';
import { SKINS, type Skin } from './skins';

const file = () => new File(Paths.document, 'block-skin.txt');

function readSkin(): Skin {
  try {
    const text = file().exists ? file().textSync() : '';
    return SKINS.find((skin) => skin === text) ?? 'plain';
  } catch {
    return 'plain';
  }
}

/** The skin of the block on this phone, and the way to take the next one. */
export function useSkin(): { skin: Skin; next: () => void } {
  const [skin, setSkin] = useState(readSkin);
  const next = () => {
    const after = SKINS[(SKINS.indexOf(skin) + 1) % SKINS.length]!;
    setSkin(after);
    try {
      file().write(after);
    } catch {
      // The app starts again with the last skin that it kept.
    }
  };
  return { skin, next };
}
