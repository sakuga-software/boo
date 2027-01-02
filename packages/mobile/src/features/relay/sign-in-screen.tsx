import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ghost } from '@/ui/ghost';
import { useRelayContext } from './relay-context';
import { Button } from '@/ui/button';
import { font } from '@/ui/fonts';
import { Label } from '@/ui/kit';
import { WelcomeBlock } from './welcome-block';
import { usePalette } from '@/ui/use-palette';

/** The sign-in to the relay, from the button to the installation of the App. */
export function SignInScreen() {
  const palette = usePalette();
  const relay = useRelayContext();
  const router = useRouter();
  const { state } = relay;
  // The finger turns the block: the page must not scroll under it.
  const [held, setHeld] = useState(false);
  if (state.status === 'signedIn') return null;

  const text = { color: palette.text };
  const muted = [styles.muted, { color: palette.muted }];
  const button = (label: string, onPress: () => void, kind: 'primary' | 'secondary' = 'primary') => (
    <Button label={label} onPress={onPress} kind={kind} palette={palette} />
  );

  let body: ReactNode;
  if (state.status === 'loading') body = <ActivityIndicator />;
  else if (state.status === 'signedOut')
    body = (
      <>
        <View style={styles.words}>
          <Text accessibilityRole="header" style={[styles.headline, text]}>
            Your pull requests, as one block
          </Text>
          <Text style={muted}>Each piece is a pull request. What needs you sticks out.</Text>
        </View>
        {state.notice ? <Text style={[styles.notice, text]}>{state.notice}</Text> : null}
        {button('Sign in with GitHub', relay.start)}
        {relay.relayUrl === relay.defaultRelayUrl ? null : (
          <Text style={[styles.small, text]}>Relay: {relay.relayUrl}</Text>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/settings')}
          style={({ pressed }) => [styles.link, pressed && styles.pressed]}
        >
          <Label weight={600} size={15} color={palette.accentText}>
            Settings
          </Label>
        </Pressable>
      </>
    );
  else {
    const { step } = state;
    if (step.step === 'starting') body = <ActivityIndicator />;
    else if (step.step === 'code')
      body = (
        <>
          <Text style={muted}>Type this code on GitHub:</Text>
          <Text
            selectable
            adjustsFontSizeToFit
            numberOfLines={1}
            accessibilityLabel={`Code ${step.userCode}`}
            style={[styles.code, text]}
          >
            {step.userCode}
          </Text>
          {button(step.opened ? 'Copy the code and open GitHub again' : 'Copy the code and open GitHub', () => {
            void relay.openGitHub();
          })}
          {step.opened ? (
            <View style={styles.row}>
              <ActivityIndicator />
              <Text style={muted}>Waiting for GitHub…</Text>
            </View>
          ) : null}
          {button('Cancel', relay.cancel, 'secondary')}
        </>
      );
    else if (step.step === 'install')
      body = (
        <>
          <Text style={muted}>The boo App is not installed on any account that you can read.</Text>
          <Text style={[styles.small, text]}>
            An owner of an organization installs it; a member can only request it.
          </Text>
          {button('Install the App on GitHub', relay.openInstall)}
          <View style={styles.row}>
            <ActivityIndicator />
            <Text style={muted}>Waiting for an installation…</Text>
          </View>
          {button('Later', relay.later, 'secondary')}
        </>
      );
    else
      body = (
        <>
          <Text style={[styles.notice, text]}>{step.message}</Text>
          {button('Try again', relay.retry)}
        </>
      );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
      <ScrollView scrollEnabled={!held} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <View style={styles.brand}>
          <Ghost palette={palette} size={30} />
          <Text style={[styles.title, text]}>boo</Text>
        </View>
        {/* A session that the phone still reads shows its own block a moment later, not an example. */}
        {state.status === 'loading' ? null : <WelcomeBlock onHold={setHeld} />}
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { ...font(700, 30), letterSpacing: -0.6 },
  words: { gap: 6 },
  headline: { ...font(700, 24), letterSpacing: -0.4, textAlign: 'center' },
  link: { minHeight: 44, paddingHorizontal: 20, justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  muted: { ...font(400, 16), textAlign: 'center' },
  small: { ...font(400, 13), textAlign: 'center', opacity: 0.7 },
  notice: { ...font(500, 15), textAlign: 'center' },
  code: { ...font(700, 40), letterSpacing: 4, fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
