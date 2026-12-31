import { Redirect } from 'expo-router';
import { PullList } from '../../pulls/pull-list';
import { useRelayContext } from '../../relay/relay-context';

export default function List() {
  const { state } = useRelayContext();
  return state.status === 'signedIn' ? <PullList /> : <Redirect href="/" />;
}
