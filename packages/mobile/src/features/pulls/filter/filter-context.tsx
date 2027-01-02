import { File, Paths } from 'expo-file-system';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { usePullsContext } from '../state/pulls-context';
import { hiddenNeeds, parseChoice, repoRows, showsRepo, toggled, type Choice, type RepoRow } from './filter';
import { useRelayContext } from '@/features/relay/relay-context';

interface RepoFilter {
  choice: Choice;
  rows: RepoRow[];
  /** What needs the person in the repositories that do not show. */
  hidden: number;
  shows: (repo: string) => boolean;
  toggle: (repo: string) => void;
  clear: () => void;
}

const FilterContext = createContext<RepoFilter>({
  choice: [],
  rows: [],
  hidden: 0,
  shows: () => true,
  toggle: () => {},
  clear: () => {},
});

const NONE: Choice = [];

// One file for each login, as for the block: another account has other repositories.
const fileOf = (login: string) => new File(Paths.document, `repositories-${encodeURIComponent(login)}.json`);

function readChoice(login: string): Choice {
  try {
    const file = fileOf(login);
    return parseChoice(file.exists ? file.textSync() : undefined);
  } catch {
    return [];
  }
}

/**
 * The repositories that the block, the list and the activity show. The notifications and the links do not read it. It
 * needs a `PullsProvider` above it.
 */
export function FilterProvider({ children }: { children: ReactNode }) {
  const relay = useRelayContext();
  const { pulls } = usePullsContext();
  const login = relay.state.status === 'signedIn' ? relay.state.connection.login : undefined;
  const [stored, setStored] = useState<{
    login: string | undefined;
    choice: Choice;
  }>({ login: undefined, choice: [] });
  // One small read for each login, before the first show of the block: after it, the pieces would change on the screen.
  if (stored.login !== login) setStored({ login, choice: login ? readChoice(login) : [] });
  const choice = stored.login === login ? stored.choice : NONE;
  const reports = pulls.state?.reports;
  const rows = useMemo(() => repoRows(reports ?? [], choice), [reports, choice]);

  const choose = useCallback(
    (next: Choice) => {
      if (!login) return;
      setStored({ login, choice: next });
      try {
        fileOf(login).write(JSON.stringify(next));
      } catch {
        // The app starts again with the last choice that it kept.
      }
    },
    [login],
  );
  const value = useMemo<RepoFilter>(
    () => ({
      choice,
      rows,
      hidden: hiddenNeeds(choice, rows),
      shows: (repo) => showsRepo(choice, repo),
      toggle: (repo) => choose(toggled(choice, repo, rows)),
      clear: () => choose([]),
    }),
    [choice, rows, choose],
  );
  return <FilterContext.Provider value={value}>{children}</FilterContext.Provider>;
}

export const useRepoFilter = () => useContext(FilterContext);
