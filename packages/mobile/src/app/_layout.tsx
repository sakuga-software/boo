import { useFonts } from 'expo-font';
import { SplashScreen, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityProvider } from '@/features/activity/activity-context';
import { FilterProvider } from '@/features/pulls/filter/filter-context';
import { MergeToastProvider } from '@/features/pulls/merge/merge-toast';
import { PullsProvider } from '@/features/pulls/state/pulls-context';
import { PushProvider } from '@/features/push/push-context';
import { QuietProvider } from '@/features/quiet/quiet-context';
import { RelayProvider } from '@/features/relay/relay-context';
import { SettingsProvider } from '@/features/settings/settings-context';
import { FONT_FILES } from '@/ui/fonts';
import { SHEET_HEIGHT } from '@/features/pulls/detail/sheet';
import { usePalette } from '@/ui/use-palette';

void SplashScreen.preventAutoHideAsync();

// A link to a pull request opens its sheet over the tabs.
export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  const [loaded, failed] = useFonts(FONT_FILES);
  const palette = usePalette();
  const ready = loaded || failed !== null;
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);
  // A font that fails to load leaves the font of the system: the app must still open.
  if (!ready) return null;
  return (
    <RelayProvider>
      <PullsProvider>
        <FilterProvider>
          <MergeToastProvider>
            <ActivityProvider>
              <SettingsProvider>
                <QuietProvider>
                  <PushProvider>
                    <Stack
                      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: palette.background } }}
                    >
                      <Stack.Screen name="(tabs)" />
                      <Stack.Screen
                        name="pull/[owner]/[repo]/[number]"
                        options={{
                          presentation: 'formSheet',
                          sheetAllowedDetents: [SHEET_HEIGHT, 1],
                          // The block stays clear and alive over the small sheet.
                          sheetLargestUndimmedDetentIndex: 0,
                          sheetGrabberVisible: true,
                          sheetCornerRadius: 24,
                        }}
                      />
                      {['read', 'checks'].map((screen) => (
                        <Stack.Screen
                          key={screen}
                          name={`${screen}/[owner]/[repo]/[number]`}
                          // They come over the sheet, so they cannot be a card of the stack under it.
                          options={{ presentation: 'fullScreenModal', animation: 'slide_from_right' }}
                        />
                      ))}
                      {['snooze', 'repositories'].map((sheet) => (
                        <Stack.Screen
                          key={sheet}
                          name={sheet}
                          options={{
                            presentation: 'transparentModal',
                            animation: 'fade',
                            contentStyle: { backgroundColor: 'transparent' },
                          }}
                        />
                      ))}
                      <Stack.Screen
                        name="merge/[owner]/[repo]/[number]"
                        options={{
                          presentation: 'transparentModal',
                          animation: 'fade',
                          contentStyle: { backgroundColor: 'transparent' },
                        }}
                      />
                    </Stack>
                    <StatusBar style="auto" />
                  </PushProvider>
                </QuietProvider>
              </SettingsProvider>
            </ActivityProvider>
          </MergeToastProvider>
        </FilterProvider>
      </PullsProvider>
    </RelayProvider>
  );
}
