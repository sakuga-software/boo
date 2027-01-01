import { File, Paths } from 'expo-file-system';
import { useCallback, useEffect, useState } from 'react';
import { useRelayContext } from '@/features/relay/relay-context';
import { parseBlock, saveBlock, type SavedBlock } from './memory';
import type { World } from '../world/world';

// One file for each login, as for the activity: another account does not see this block.
const fileOf = (login: string) => new File(Paths.document, `block-${encodeURIComponent(login)}.json`);

/** The block that the person left on this phone, and the way to keep the one of now. */
export function useMemory(): { loaded: boolean; saved: SavedBlock | undefined; keep: (world: World) => void } {
  const relay = useRelayContext();
  const login = relay.state.status === 'signedIn' ? relay.state.connection.login : undefined;
  const [read, setRead] = useState<{ login: string; saved: SavedBlock | undefined }>();

  useEffect(() => {
    if (!login) return;
    let current = true;
    const load = async () => {
      const file = fileOf(login);
      return file.exists ? file.text() : undefined;
    };
    void load()
      .catch(() => undefined)
      .then((text) => {
        if (current) setRead({ login, saved: parseBlock(text) });
      });
    return () => {
      current = false;
    };
  }, [login]);

  const keep = useCallback(
    (world: World) => {
      if (!login) return;
      try {
        fileOf(login).write(JSON.stringify(saveBlock(world, new Date())));
      } catch {
        // A block that the phone cannot keep is built again at the next start.
      }
    },
    [login],
  );
  const mine = read?.login === login ? read : undefined;
  return { loaded: mine !== undefined, saved: mine?.saved, keep };
}
