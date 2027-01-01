import { BlockHome } from '@/features/block/home/block-home';
import { useRelayContext } from '@/features/relay/relay-context';
import { SignInScreen } from '@/features/relay/sign-in-screen';

// The home: the sign-in to the relay, then the block of the pull requests.
export default function Home() {
  const { state } = useRelayContext();
  return state.status === 'signedIn' ? <BlockHome /> : <SignInScreen />;
}
