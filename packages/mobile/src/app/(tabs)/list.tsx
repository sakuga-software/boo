import { Redirect } from 'expo-router';
import { PullList } from '@/features/pulls/list/pull-list';
import { useRelayContext } from '@/features/relay/relay-context';

export default function List() {
  const { state } = useRelayContext();
  return state.status === 'signedIn' ? <PullList /> : <Redirect href="/" />;
}
