import {
  DarkTheme,
  ThemeProvider,
} from "@react-navigation/native";
import { Sora_600SemiBold } from "@expo-google-fonts/sora/600SemiBold";
import { PlusJakartaSans_400Regular } from "@expo-google-fonts/plus-jakarta-sans/400Regular";
import { PlusJakartaSans_500Medium } from "@expo-google-fonts/plus-jakarta-sans/500Medium";
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { palette } from "@/constants/palette";
import { useFonts } from "expo-font";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { AppState, AppStateStatus, Platform } from "react-native";
import "react-native-reanimated";

import { BackupForegroundSync } from "@/components/backup/backup-foreground-sync";
import { PrivacySync } from "@/components/privacy/privacy-sync";
import { PaymentReminderSync } from "@/components/reminders/reminder-sync";
import { SplashScreen as AppSplashScreen } from "@/components/splash-screen";
import { ZakatReminderSync } from "@/components/zakat/reminder-sync";
import { StateNisabSync } from "@/components/zakat/state-nisab-sync";
import { registerBackupBackgroundTask } from "@/services/backup-background-task";
import { registerReminderBackgroundTask } from "@/services/reminder-background-task";
import { registerZakatBackgroundTask } from "@/services/zakat-background-task";

import "@/global.css";

import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { SafeAreaProvider } from "react-native-safe-area-context";

// React Query's refetch-on-focus only fires automatically on web, where it
// listens to the browser's visibilitychange event. On native it needs to be
// told about app foreground/background transitions explicitly — without
// this, data (and anything derived from it, like zakat reminders) only ever
// refreshes on a cold launch, not when the app resumes from the background.
function onAppStateChange(status: AppStateStatus) {
  if (Platform.OS !== "web") {
    focusManager.setFocused(status === "active");
  }
}

const MIN_SPLASH_MS = 1100;

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

export const unstable_settings = {
  anchor: "(tabs)",
};

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());
  const [isReady, setIsReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    Sora_600SemiBold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  useEffect(() => {
    // Android 12+ constrains the native OS splash to a small centered icon
    // regardless of config, so we hide it as soon as possible and hand off
    // to our own full-bleed animated splash (AppSplashScreen) in JS instead
    // of holding the native one on screen.
    SplashScreen.hideAsync();
    // Minimum time on the branded splash: just long enough for its one-shot
    // animation (~1.06s: 120ms delay + 700ms measure + 240ms line) to finish.
    // The app still also waits on fonts below, so it never shows early.
    const timer = setTimeout(() => setIsReady(true), MIN_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener(
      "change",
      onAppStateChange,
    );
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    registerZakatBackgroundTask().catch((err) =>
      console.warn("Failed to register zakat background task", err),
    );
    registerReminderBackgroundTask().catch((err) =>
      console.warn("Failed to register payment reminder background task", err),
    );
    registerBackupBackgroundTask().catch((err) =>
      console.warn("Failed to register backup background task", err),
    );
  }, []);

  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider
            value={{
              ...DarkTheme,
              colors: { ...DarkTheme.colors, background: palette.ground, card: palette.ground },
            }}
          >
            {isReady && (fontsLoaded || fontError) ? (
              <>
                <ZakatReminderSync />
                <StateNisabSync />
                <PaymentReminderSync />
                <BackupForegroundSync />
                <PrivacySync />
                <Stack screenOptions={{ contentStyle: { backgroundColor: palette.ground } }}>
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                  <Stack.Screen
                    name="asset/[id]"
                    options={{ headerShown: false }}
                  />
                  <Stack.Screen
                    name="liability/[id]"
                    options={{ headerShown: false }}
                  />
                  <Stack.Screen name="backup" options={{ headerShown: false }} />
                  <Stack.Screen name="reminders" options={{ headerShown: false }} />
                  <Stack.Screen name="document-vault" options={{ headerShown: false }} />
                  <Stack.Screen name="tax-relief" options={{ headerShown: false }} />
                </Stack>
                <StatusBar style="light" />
              </>
            ) : (
              <AppSplashScreen />
            )}
          </ThemeProvider>
        </QueryClientProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
