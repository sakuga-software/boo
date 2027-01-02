import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LeftSheet } from './left-sheet';
import { PullScreen } from './pull-screen';
import { useLeftPull } from './use-left-pull';
import { usePullsContext } from '../state/pulls-context';
import { useRelayContext } from '@/features/relay/relay-context';
import { BigButton, Label } from '@/ui/kit';
import { useNow } from '@/ui/use-now';
import { usePalette } from '@/ui/use-palette';

/** The sheet of a pull request: what to do for an open one, what happened for one that left the list. */
export function SheetScreen() {
  const palette = usePalette();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const relay = useRelayContext();
  const { pulls } = usePullsContext();
  const now = useNow();
  const [failedToOpen, setFailedToOpen] = useState<string>();
  const { owner, repo, number, mergedAt } = useLocalSearchParams<{
    owner: string;
    repo: string;
    number: string;
    /** The block knows when a pull request that left the list was merged. */
    mergedAt?: string;
  }>();
  const name = `${owner}/${repo}`;
  const listed = pulls.state?.reports.find((item) => item.repo === name && String(item.number) === number);
  const loaded = pulls.state !== undefined || !pulls.loading;
  const left = useLeftPull(name, Number(number), listed, loaded, mergedAt);
  if (relay.state.status !== 'signedIn') return <Redirect href="/" />;
  const { pull } = left;
  if (!pull && listed) return <PullScreen />;

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  const github = () => {
    if (!pull) return;
    Linking.openURL(pull.url).then(
      () => setFailedToOpen(undefined),
      () => setFailedToOpen(pull.url),
    );
  };
  const read = () =>
    router.push({
      pathname: '/read/[owner]/[repo]/[number]',
      params: { owner: owner!, repo: repo!, number: number! },
    });
  const canRead = pull?.state === 'merged';
  const colors = { backgroundColor: palette.bar, borderTopColor: palette.barLine };
  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      {/* The native sheet gives a wrong size to a list that it finds. It does not look in a view that stays. */}
      <View collapsable={false} style={styles.screen}>
        <View collapsable={false} style={styles.screen}>
          <ScrollView style={styles.screen} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
            {pull ? (
              <LeftSheet state={{ ...left, pull }} palette={palette} now={now} onGitHub={github} onClose={close} />
            ) : (
              <ActivityIndicator color={palette.muted} accessibilityLabel="Reading the pull request" />
            )}
            {failedToOpen ? (
              <Label size={13} color={palette.tones.red} lines={3}>
                {`The phone could not open ${failedToOpen}.`}
              </Label>
            ) : null}
          </ScrollView>
        </View>
      </View>
      {pull ? (
        <View style={[styles.bar, colors, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <BigButton
            label={canRead ? 'Read the change' : 'View on GitHub'}
            icon={canRead ? 'eye' : 'external'}
            onPress={canRead ? read : github}
            bg={palette.accent}
            fg={palette.onAccent}
            size={16}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, minWidth: 0 },
  content: { paddingHorizontal: 16, paddingTop: 26, paddingBottom: 20, gap: 18 },
  bar: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 10,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
  },
});
