import { createContext, useContext, type ReactNode } from 'react';
import { withAbortReason } from '@/features/relay/connection';
import { useRelayContext } from '@/features/relay/relay-context';
import { useActions } from './use-actions';
import { usePulls } from './use-pulls';

const PullsContext = createContext<
  (ReturnType<typeof usePulls> & { actions: ReturnType<typeof useActions> }) | undefined
>(undefined);

const relayFetch = withAbortReason(fetch);

/** Gives one list of the pull requests of the signed-in session to every screen. It needs a `RelayProvider` above it. */
export function PullsProvider({ children }: { children: ReactNode }) {
  const relay = useRelayContext();
  const connection = relay.state.status === 'signedIn' ? relay.state.connection : undefined;
  // A 401 of the list checks the session with the path of the sign-in: a session that the relay no
  // longer knows signs out there, and the phone forgets it.
  const pulls = usePulls(connection, relayFetch, (expired) => void relay.checkAgain(expired));
  const actions = useActions(connection, relayFetch, pulls.reread, (expired) => void relay.checkAgain(expired));
  return <PullsContext.Provider value={{ ...pulls, actions }}>{children}</PullsContext.Provider>;
}

/** The list of `PullsProvider`. */
export function usePullsContext() {
  const pulls = useContext(PullsContext);
  if (!pulls) throw new Error('usePullsContext needs a PullsProvider above it.');
  return pulls;
}
