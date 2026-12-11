import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from "@react-navigation/native";
import { Sora_600SemiBold } from "@expo-google-fonts/sora/600SemiBold";
import { PlusJakartaSans_400Regular } from "@expo-google-fonts/plus-jakarta-sans/400Regular";
import { PlusJakartaSans_500Medium } from "@expo-google-fonts/plus-jakarta-sans/500Medium";
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { palette } from "@/constants/palette";
import { getDestination, tabHref } from "@/constants/destinations";
import { useFonts } from "expo-font";
import { router, Stack, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { Fragment, useEffect, useRef, useState } from "react";
import { ThemeVeil } from "@/components/theme-veil";
import { applyPalette, isLightColor, syncCssVariables } from "@/constants/themes";
import { purgeLegacyDataSourceKey, shouldShowSignInGate } from "@/local/data-source";
import { initServerSession, onServerSessionChange } from "@/local/server-session";
import { ServerSignInGate } from "@/components/server-auth/server-sign-in-gate";
import { getDockSlots, getThemeSettings } from "@/local/ui-settings-service";
import { dockSlotsAtom } from "@/state/dock.state";
import { customThemeAtom, themeIdAtom, themeReopen } from "@/state/theme.state";
import { AppState, AppStateStatus, Platform } from "react-native";
import "react-native-reanimated";

import { BackupForegroundSync } from "@/components/backup/backup-foreground-sync";
import { OfflineBanner } from "@/components/offline-banner";
import { ServerMirrorSync } from "@/components/server-mirror-sync";
import { PrivacySync } from "@/components/privacy/privacy-sync";
import { TransactionCaptureSync } from "@/components/transactions/capture-sync";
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

// Start from the default theme so the splash and any retained native CSS
// variables (they survive a JS reload) agree before the saved theme loads.
applyPalette("teal");
syncCssVariables();

// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

export const unstable_settings = {
  anchor: "(tabs)",
};

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient());
  const [isReady, setIsReady] = useState(false);
  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;
  const [themeId, setThemeIdAtom] = useAtom(themeIdAtom);
  const [custom, setCustomAtom] = useAtom(customThemeAtom);
  const setDockSlots = useSetAtom(dockSlotsAtom);
  const dockSlots = useAtomValue(dockSlotsAtom);
  // Latest dock slots for the session listener below, which sits in a
  // mount-only effect closure and cannot read the atom value directly.
  const dockSlotsRef = useRef(dockSlots);
  dockSlotsRef.current = dockSlots;
  const themeKey = themeId === "custom" ? `custom-${JSON.stringify(custom)}` : themeId;
  const [themeLoaded, setThemeLoaded] = useState(false);
  const [sourceLoaded, setSourceLoaded] = useState(false);
  // Signed-out is always gated.
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const appliedTheme = useRef<string | null>(null);
  // Apply before children render so they read the right palette.
  if (appliedTheme.current !== themeKey) {
    applyPalette(themeId, custom);
    appliedTheme.current = themeKey;
  }
  const isLight = isLightColor(palette.ground);

  // CSS variables notify subscribed components, so they are synced from event
  // handlers / promise callbacks (here and in the theme screens), never render.
  useEffect(() => {
    const theme = getThemeSettings()
      .then((t) => {
        applyPalette(t.themeId, t.custom);
        syncCssVariables();
        setCustomAtom(t.custom);
        setThemeIdAtom(t.themeId);
      })
      .catch((err) => console.warn("Failed to load theme", err));
    const dock = getDockSlots()
      .then(setDockSlots)
      .catch((err) => console.warn("Failed to load tab bar layout", err));
    Promise.all([theme, dock]).finally(() => setThemeLoaded(true));
  }, [setThemeIdAtom, setCustomAtom, setDockSlots]);

  // Whether anyone is signed in must be known before the first screen reads
  // anything (the gate covers the app while signed out).
  useEffect(() => {
    let signedIn = false;
    const refreshGate = () => setNeedsSignIn(shouldShowSignInGate(signedIn));
    // Retired mode-flag cleanup: fire-and-forget, never blocks startup.
    void purgeLegacyDataSourceKey();
    initServerSession()
      .then((s) => {
        signedIn = s !== null;
      })
      .catch((err) => console.warn("Failed to load server session", err))
      .finally(() => {
        refreshGate();
        setSourceLoaded(true);
      });
    // Signing in changes whose server data the screens show: drop whatever was
    // fetched for the previous account, and land on the first dock tab (the
    // customisable home). Signing out only lifts the gate over the screens —
    // no invalidation (nothing may fetch successfully signed-out anyway).
    const offSession = onServerSessionChange((s) => {
      const wasSignedIn = signedIn;
      signedIn = s !== null;
      if (s !== null && !wasSignedIn) {
        // Land on the first dock tab BEFORE the gate lifts, synchronously from
        // the already-loaded slots — an async hop would flash the previous
        // tab (usually Backup, where the account card lives) for a few frames.
        // Dock slots hold destination ids; tabHref wants the tab route name.
        const first = dockSlotsRef.current[0];
        if (first) {
          router.navigate(tabHref(getDestination(first)?.tab ?? "index"));
        } else {
          getDockSlots()
            .then((slots) => {
              const f = slots[0];
              if (f) router.navigate(tabHref(getDestination(f)?.tab ?? "index"));
            })
            .catch(() => {});
        }
      }
      refreshGate();
      if (s !== null) {
        // Drop results cached while signed out (mirror-empty fallbacks resolve
        // to [] and would render as empty states during the refetch). resetQueries
        // returns every query to pending AND refetches the active ones, so first
        // paint is the loading skeleton until fresh data lands. (removeQueries
        // would leave active queries idle with no refetch trigger.)
        void queryClient.resetQueries().catch(() => {});
      }
    });
    return () => {
      offSession();
    };
  }, [queryClient]);

  useEffect(() => {
    if (!themeReopen.pending) return;
    themeReopen.pending = false;
    // Router state lives above the remounted tree and usually survives it, so
    // the Theme screen is typically still open; pushing again would stack a
    // duplicate (needing two back presses) and replay the slide-in as a second blink.
    // "/tab-theme" is the Theme screen pinned to the tab bar.
    if (pathnameRef.current.startsWith("/theme") || pathnameRef.current === "/tab-theme") return;
    const t = setTimeout(() => router.push("/theme"), 100);
    return () => clearTimeout(t);
  }, [themeKey]);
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
              ...(isLight ? DefaultTheme : DarkTheme),
              colors: { ...(isLight ? DefaultTheme : DarkTheme).colors, background: palette.ground, card: palette.ground },
            }}
          >
            {isReady && themeLoaded && sourceLoaded && (fontsLoaded || fontError) ? (
              <Fragment key={themeKey}>
                <ZakatReminderSync />
                <StateNisabSync />
                <PaymentReminderSync />
                <BackupForegroundSync />
                <PrivacySync />
                <TransactionCaptureSync />
                <ServerMirrorSync />
                <OfflineBanner />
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
                  <Stack.Screen name="goals" options={{ headerShown: false }} />
                  <Stack.Screen name="document-vault" options={{ headerShown: false }} />
                  <Stack.Screen name="tax-relief" options={{ headerShown: false }} />
                  <Stack.Screen name="theme" options={{ headerShown: false }} />
                  <Stack.Screen name="theme-custom" options={{ headerShown: false }} />
                  <Stack.Screen name="dock-settings" options={{ headerShown: false }} />
                  {/* Pushed versions of tab screens, opened from More when not pinned. */}
                  <Stack.Screen name="home" options={{ headerShown: false }} />
                  <Stack.Screen name="activity" options={{ headerShown: false }} />
                  <Stack.Screen name="commitments" options={{ headerShown: false }} />
                  <Stack.Screen name="zakat" options={{ headerShown: false }} />
                  <Stack.Screen name="reports" options={{ headerShown: false }} />
                </Stack>
                {needsSignIn ? <ServerSignInGate /> : null}
                <StatusBar style={isLight ? "dark" : "light"} />
              </Fragment>
            ) : (
              <AppSplashScreen />
            )}
            <ThemeVeil />
          </ThemeProvider>
        </QueryClientProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
