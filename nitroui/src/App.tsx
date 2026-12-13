import { useEffect, useMemo, useState, type ComponentType } from 'react'
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query'
import { Provider, getDefaultStore, useAtom, useAtomValue } from 'jotai'
import { Platform } from 'nitro-ui-core'
import { createBottomTabNavigator, createStackNavigator, NavigationContainer, type TabBarSymbol } from 'nitro-ui-navigation'
import { TapGestureRecognizer, Text, View, useSafeAreaInsets } from 'nitro-ui-renderer'
import tabHomeIcon from './assets/icons/tab-home.svg'
import tabActivityIcon from './assets/icons/tab-activity.svg'
import tabCommitmentIcon from './assets/icons/tab-commitment.svg'
import tabReportsIcon from './assets/icons/tab-reports.svg'
import tabGoalsIcon from './assets/icons/tab-goals.svg'
import tabZakatIcon from './assets/icons/tab-zakat.svg'
import tabRemindersIcon from './assets/icons/tab-reminders.svg'
import tabVaultIcon from './assets/icons/tab-vault.svg'
import tabTaxIcon from './assets/icons/tab-tax.svg'
import tabThemeIcon from './assets/icons/tab-theme.svg'
import tabBackupIcon from './assets/icons/tab-backup.svg'
import tabMoreIcon from './assets/icons/tab-more.svg'
import { palette } from './constants/palette'
import { applyPalette, syncCssVariables } from './constants/themes'
import { normalizeDockSlots } from './constants/destinations'
import { haptic } from './constants/motion'
import { navigateToAssetDetail, navigateToDestination, navigateToLiabilityDetail, navigationRef } from './hooks/use-destination-nav'
import { addDeepLinkListener, getInitialDeepLink, parseDeepLink } from './platform/deep-links'
import { QuickAddSheet } from './components/silver/quick-add'
import { dockSlotsAtom } from './state/dock.state'
import { getThemeSettings } from './local/ui-settings-service'
import { customThemeAtom, themeIdAtom } from './state/theme.state'
import { purgeLegacyDataSourceKey, shouldShowSignInGate } from './local/data-source'
import { initServerSession, onServerSessionChange } from './local/server-session'
import { drainPendingBackgroundTasks } from './platform/background-tasks'
import { addAppStateListener } from './platform/app-state'
import { BackupForegroundSync } from './components/syncs/backup-foreground-sync'
import { OfflineBanner } from './components/syncs/offline-banner'
import { PrivacySync } from './components/syncs/privacy-sync'
import { PaymentReminderSync } from './components/syncs/reminder-sync'
import { ServerMirrorSync } from './components/syncs/server-mirror-sync'
import { TransactionCaptureSync } from './components/syncs/capture-sync'
import { ZakatReminderSync } from './components/syncs/zakat-reminder-sync'
import { StateNisabSync } from './components/syncs/state-nisab-sync'
import { ServerSignInGate } from './components/server-auth/server-sign-in-gate'
import { consumeBackInterceptor, hasBackInterceptor } from './components/silver/sheet-host'
import { ThemeVeil } from './components/theme-veil'
import { registerBackupBackgroundTask } from './services/backup-background-task'
import { registerReminderBackgroundTask } from './services/reminder-background-task'
import { registerZakatBackgroundTask } from './services/zakat-background-task'
import { AssetDetailScreen } from './screens/AssetDetailScreen'
import { BackupScreen } from './screens/BackupScreen'
import { CommitmentsScreen } from './screens/CommitmentsScreen'
import { DockSettingsScreen } from './screens/DockSettingsScreen'
import { GoalsScreen } from './screens/GoalsScreen'
import { HomeScreen } from './screens/HomeScreen'
import { LiabilityDetailScreen } from './screens/LiabilityDetailScreen'
import { MoreScreen } from './screens/MoreScreen'
import { RemindersScreen } from './screens/RemindersScreen'
import { ReportsScreen } from './screens/ReportsScreen'
import { TaxScreen } from './screens/TaxScreen'
import { SplashScreen } from './components/splash-screen'
import { ThemeCustomScreen } from './screens/ThemeCustomScreen'
import { ThemeScreen } from './screens/ThemeScreen'
import { TransactionsScreen } from './screens/TransactionsScreen'
import { VaultScreen } from './screens/VaultScreen'
import { ZakatScreen } from './screens/ZakatScreen'

// Typed route maps per nitro-ui-navigation docs: no-param routes are `undefined`.
// Keep in sync with src/hooks/use-destination-nav.ts, which owns the
// destination-id -> route-name mapping used by useDestinationNav()/services.
//
// Route map (NitroUI name -> DESTINATIONS entry / mobile equivalent):
//   Tabs (root stack, no params except nested `screen`)
//     |- Home        tab twin of destination "home"       (mobile tab "index",        href "/home")
//     |- Activity    tab twin of destination "activity"   (mobile tab "transactions", href "/activity")
//     |- Commitment  tab twin of destination "commitment" (mobile tab "liability",    href "/commitments")
//     |- Reports     tab twin of destination "reports"    (mobile tab "tab-reports",  href "/reports")
//     |- Goals       tab twin of destination "goals"      (mobile tab "tab-goals",    href "/goals")
//     |- Zakat       tab twin of destination "zakat"      (mobile tab "zakat-tracker", href "/zakat")
//     |- Reminders   tab twin of destination "reminders"  (mobile tab "tab-reminders", href "/reminders")
//     |- Vault       tab twin of destination "vault"      (mobile tab "tab-vault",    href "/document-vault")
//     |- Tax         tab twin of destination "tax"        (mobile tab "tab-tax",      href "/tax-relief")
//     |- Theme       tab twin of destination "theme"      (mobile tab "tab-theme",    href "/theme")
//     |- Backup      tab twin of destination "backup"     (mobile tab "tab-backup",   href "/backup")
//     |- More        always-last tab, no DESTINATIONS entry
//   The live Tab navigator only registers the twins of the pinned dock
//   slots (in slot order) + More; see Tabs() below.
//   HomePushed        destination "home"       (mobile pushed href "/home")
//   ActivityPushed    destination "activity"   (mobile pushed href "/activity")
//   CommitmentPushed  destination "commitment" (mobile pushed href "/commitments")
//   ReportsPushed     destination "reports"    (mobile pushed href "/reports")
//   GoalsPushed       destination "goals"      (mobile pushed href "/goals")
//   ZakatPushed       destination "zakat"      (mobile pushed href "/zakat")
//   RemindersPushed   destination "reminders"  (mobile pushed href "/reminders")
//   VaultPushed       destination "vault"      (mobile pushed href "/document-vault")
//   TaxPushed         destination "tax"        (mobile pushed href "/tax-relief")
//   ThemePushed       destination "theme"      (mobile pushed href "/theme")
//   BackupPushed      destination "backup"     (mobile pushed href "/backup")
//   DockSettings      (mobile /dock-settings, pushed from MoreScreen)
//   AssetDetail       { id: string }           (mobile app/asset/[id].tsx)
//   LiabilityDetail   { id: string }           (mobile app/liability/[id].tsx)
type TabRoutes = {
  Home: undefined
  Activity: undefined
  Commitment: undefined
  Reports: undefined
  Goals: undefined
  Zakat: undefined
  Reminders: undefined
  Vault: undefined
  Tax: undefined
  Theme: undefined
  Backup: undefined
  More: undefined
}

type RootStackRoutes = {
  Tabs: { screen?: keyof TabRoutes; params?: Record<string, unknown> }
  HomePushed: undefined
  ActivityPushed: undefined
  CommitmentPushed: undefined
  ReportsPushed: undefined
  GoalsPushed: undefined
  ZakatPushed: undefined
  RemindersPushed: undefined
  VaultPushed: undefined
  TaxPushed: undefined
  ThemePushed: undefined
  ThemeCustom: undefined
  BackupPushed: undefined
  DockSettings: undefined
  AssetDetail: { id: string }
  LiabilityDetail: { id: string }
}

const Tab = createBottomTabNavigator<TabRoutes>()
const Stack = createStackNavigator<RootStackRoutes>()

// Dock-driven tab twins: destination id -> tab route + screen component
// (the same component as its pushed stack twin below) + iOS SF Symbol
// (validated against the installed sf-symbols-typescript types via
// TabBarSymbol). `title` is the destination's short label (mobile dock
// parity). Keep route names in sync with TAB_ROUTE_BY_DESTINATION_ID in
// src/hooks/use-destination-nav.ts.
type TabTwin = {
  route: Exclude<keyof TabRoutes, 'More'>
  component: ComponentType<any>
  sfSymbol: TabBarSymbol['sfSymbol']
  androidIcon: typeof tabHomeIcon
  title: string
}

const TAB_TWIN_BY_DESTINATION_ID: Record<string, TabTwin> = {
  home: { route: 'Home', component: HomeScreen, sfSymbol: 'house', androidIcon: tabHomeIcon, title: 'Home' },
  activity: { route: 'Activity', component: TransactionsScreen, sfSymbol: 'arrow.left.arrow.right', androidIcon: tabActivityIcon, title: 'Activity' },
  commitment: { route: 'Commitment', component: CommitmentsScreen, sfSymbol: 'creditcard', androidIcon: tabCommitmentIcon, title: 'Commitment' },
  reports: { route: 'Reports', component: ReportsScreen, sfSymbol: 'chart.pie', androidIcon: tabReportsIcon, title: 'Reports' },
  goals: { route: 'Goals', component: GoalsScreen, sfSymbol: 'flag', androidIcon: tabGoalsIcon, title: 'Goals' },
  zakat: { route: 'Zakat', component: ZakatScreen, sfSymbol: 'moon', androidIcon: tabZakatIcon, title: 'Zakat' },
  reminders: { route: 'Reminders', component: RemindersScreen, sfSymbol: 'bell', androidIcon: tabRemindersIcon, title: 'Reminders' },
  vault: { route: 'Vault', component: VaultScreen, sfSymbol: 'lock', androidIcon: tabVaultIcon, title: 'Vault' },
  tax: { route: 'Tax', component: TaxScreen, sfSymbol: 'receipt', androidIcon: tabTaxIcon, title: 'Tax' },
  theme: { route: 'Theme', component: ThemeScreen, sfSymbol: 'paintpalette', androidIcon: tabThemeIcon, title: 'Theme' },
  backup: { route: 'Backup', component: BackupScreen, sfSymbol: 'gearshape', androidIcon: tabBackupIcon, title: 'Backup' },
}

// Android tab icons: per-destination outline SVGs in assets/icons/tab-*.svg
// (generated from Ionicons paths; resting state only). Focused variants
// are not wireable today: no per-state assets exist in src/assets/icons,
// and nitro-ui-navigation's TabBarIcon is a single TabBarImage |
// TabBarSymbol with no focused/unfocused slot.
// QueryClientProvider is wired below (mobile parity) so the ported
// services' hooks and the startup sync components can run; most screens
// still call the ported local services directly. Jotai: Provider below is
// bound to the default store (getDefaultStore()), no new store is created.
function Tabs() {
  const rawSlots = useAtomValue(dockSlotsAtom)
  // normalizeDockSlots guarantees 3 distinct known ids (defaults otherwise),
  // so empty/invalid slots can never produce an empty tab bar.
  const slots = normalizeDockSlots(rawSlots)
  const twins = slots
    .map((id) => TAB_TWIN_BY_DESTINATION_ID[id])
    .filter((twin): twin is TabTwin => twin !== undefined)
  const pinned = twins.length > 0 ? twins : [TAB_TWIN_BY_DESTINATION_ID.home]
  const insets = useSafeAreaInsets()
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  // Centre "+" above the native tab bar: QuickAddButton's floating mode is
  // fixed bottom-right (right: 20), so compose the same gold circle here
  // (TapGestureRecognizer + selection haptic, as in quick-add.tsx) and open
  // the shared QuickAddSheet. Sibling of the Tab navigator, so it shows on
  // every tab screen and never on pushed routes (which have no tab bar).
  const quickAddTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      haptic.select()
      setQuickAddOpen(true)
    }
    return recognizer
  }, [])
  // nitro-ui-navigation has no custom tabBar and shows every registered
  // Tab.Screen, so remount the navigator (key = slot list) registering
  // ONLY the pinned twins, in dock order, + More last.
  return (
    <>
    <Tab.Navigator key={slots.join(',')} initialRouteName={pinned[0].route}>
      {pinned.map((twin) => (
        <Tab.Screen
          key={twin.route}
          name={twin.route}
          component={twin.component}
          options={{
            title: twin.title,
            tabBarIcon: Platform.select({
              ios: { sfSymbol: twin.sfSymbol },
              android: twin.androidIcon,
            }),
          }}
        />
      ))}
      <Tab.Screen name="More" component={MoreScreen} options={{ title: 'More', tabBarIcon: Platform.select({ ios: { sfSymbol: 'ellipsis.circle' }, android: tabMoreIcon }) }} />
    </Tab.Navigator>
    <View
      layout={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 56, alignItems: 'center' }}
    >
      <View
        layout={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 1 }}
        style={{ background: palette.gold, borderColor: palette.gold, cornerRadius: 28 }}
        gestureRecognizers={[quickAddTap]}
      >
        <Text color={palette.ground} fontSize={28} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">+</Text>
      </View>
    </View>
    <QuickAddSheet visible={quickAddOpen} onClose={() => setQuickAddOpen(false)} />
    </>
  )
}

// (All pushed destinations and both detail routes now render real screens;
// ThemePushed -> ThemeScreen, BackupPushed -> BackupScreen, etc.)

// Deep links: nitro-ui-navigation's NavigationContainer has no `linking`
// prop (see docs/navigation/components/navigation-container.md:
// children/initialState/onReady/onStateChange/onUnhandledAction/theme/
// navigationInChildEnabled/ref only), so incoming `zakattracker://` URLs
// are handled imperatively in App() below via src/platform/deep-links.ts
// (cold-start URL + live listener) -> the imperative nav helpers in
// src/hooks/use-destination-nav.ts.
export function App() {
  const [queryClient] = useState(() => new QueryClient())
  const [themeLoaded, setThemeLoaded] = useState(false)
  const [sourceLoaded, setSourceLoaded] = useState(false)
  // Signed-out is always gated (mobile _layout parity).
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [themeId, setThemeIdAtom] = useAtom(themeIdAtom)
  const [custom, setCustomAtom] = useAtom(customThemeAtom)
  const themeKey = themeId === 'custom' ? `custom-${JSON.stringify(custom)}` : themeId
  // Load saved theme before first paint of the navigator tree (mirrors
  // mobile _layout): applyPalette mutates the live JS palette object.
  useEffect(() => {
    getThemeSettings()
      .then((t) => {
        setCustomAtom(t.custom)
        setThemeIdAtom(t.themeId)
      })
      .catch((err) => console.warn('Failed to load theme', err))
      .finally(() => setThemeLoaded(true))
    // Once: subsequent changes flow through ThemeScreen (apply + persist +
    // atom); remount via themeKey below recolors palette readers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Whether anyone is signed in must be known before the gate lifts
  // (mirrors mobile _layout): purge the retired mode key, load the server
  // session, then keep `needsSignIn` in step with sign-in/sign-out anywhere
  // in the app. Signing in drops query results fetched for the previous
  // account (resetQueries, as mobile does); mobile also navigates to the
  // first dock tab synchronously here — skipped in NitroUI (the gate
  // simply lifts over the current screen).
  // Note: HomeScreen also calls initServerSession() (its own smoke read);
  // the re-read is idempotent, so no duplication risk.
  useEffect(() => {
    let live = true
    let signedIn = false
    const refreshGate = () => {
      if (live) setNeedsSignIn(shouldShowSignInGate(signedIn))
    }
    // Retired mode-flag cleanup: fire-and-forget, never blocks startup.
    void purgeLegacyDataSourceKey()
    initServerSession()
      .then((s) => {
        signedIn = s !== null
      })
      .catch((err) => console.warn('Failed to load server session', err))
      .finally(() => {
        refreshGate()
        if (live) setSourceLoaded(true)
      })
    const offSession = onServerSessionChange((s) => {
      const wasSignedIn = signedIn
      signedIn = s !== null
      refreshGate()
      if (s !== null && !wasSignedIn) {
        void queryClient.resetQueries().catch(() => {})
      }
    })
    return () => {
      live = false
      offSession()
    }
  }, [queryClient])
  // Mobile parity: react-query refetch-on-focus needs explicit
  // foreground/background notification on native (it only auto-fires on
  // web). The AppLifecycle module (Modules/AppLifecycle) supplies it.
  useEffect(() => {
    const subscription = addAppStateListener((state) => {
      focusManager.setFocused(state === 'active')
    })
    return () => subscription.remove()
  }, [])
  useEffect(() => {
    applyPalette(themeId, custom)
    syncCssVariables()
  }, [themeId, custom])
  // Background work: native periodic workers only set pending flags (no
  // headless JS in NitroUI); register the schedules, then drain any work
  // that fired while the app was closed. Importing the three services
  // above ran their defineTask side effects (executors registered).
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        await registerZakatBackgroundTask()
        await registerReminderBackgroundTask()
        await registerBackupBackgroundTask()
      } catch (err) {
        console.warn('Failed to register background tasks', err)
      }
      if (cancelled) return
      try {
        await drainPendingBackgroundTasks()
      } catch (err) {
        console.warn('Failed to drain pending background tasks', err)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])
  // Deep links (mobile `zakattracker://` parity): handle the cold-start URL
  // once, then subscribe for warm links. parseDeepLink yields at most one
  // target kind per URL; asset/liability ids push their detail routes,
  // destination ids go through navigateToDestination (pinned -> tab twin,
  // otherwise pushed). Failures are logged, never fatal.
  useEffect(() => {
    const handleDeepLink = (url: string) => {
      try {
        const parsed = parseDeepLink(url)
        if (!parsed) return
        if (parsed.assetId) navigateToAssetDetail(parsed.assetId)
        else if (parsed.liabilityId) navigateToLiabilityDetail(parsed.liabilityId)
        // theme-custom has no DESTINATIONS entry (parseDeepLink passes it
        // through verbatim) — push the ThemeCustom editor route directly.
        else if (parsed.destinationId === 'theme-custom') {
          const nav = navigationRef.current as unknown as { dispatch?: (a: unknown) => void; navigate?: (n: string) => void } | null
          if (nav?.dispatch) nav.dispatch({ type: 'PUSH', payload: { name: 'ThemeCustom' } })
          else nav?.navigate?.('ThemeCustom')
        }
        else if (parsed.destinationId) navigateToDestination(parsed.destinationId)
      } catch (err) {
        console.warn('Failed to handle deep link', err)
      }
    }
    try {
      const initial = getInitialDeepLink()
      if (initial) handleDeepLink(initial)
    } catch (err) {
      console.warn('Failed to read initial deep link', err)
    }
    const subscription = addDeepLinkListener(handleDeepLink)
    return () => subscription.remove()
  }, [])
  const startupReady = themeLoaded && sourceLoaded
  // Branded splash shows for a minimum beat (mobile MIN_SPLASH_MS) and
  // until startup data is loaded; then the navigator mounts.
  const [splashDone, setSplashDone] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSplashDone(true), 1100)
    return () => clearTimeout(timer)
  }, [])
  const ready = startupReady && splashDone
  // Android Back pass-through at the stack root. nitro-ui-navigation's
  // onAndroidBackPress is `() => void` (StackNavigationOptions): there is
  // no boolean return to decline a press — while a handler is installed
  // the native stack skips its pop/exit entirely, and clearing the option
  // is the documented way to restore normal behaviour (root: system Back
  // exits; pushed: native pop). So the handler below is installed only
  // while an overlay has registered a back-interceptor. The sheet-host
  // registry exposes no subscription, so poll its state at 250ms and
  // re-render only when it flips; a Back press inside that window after
  // an overlay opens/closes can still take the previous path (one press
  // exits instead of closing, or is swallowed at root) — narrow, and the
  // next press is correct.
  const [hasOverlayBack, setHasOverlayBack] = useState(() => hasBackInterceptor())
  useEffect(() => {
    const timer = setInterval(() => {
      const current = hasBackInterceptor()
      setHasOverlayBack((prev) => (prev === current ? prev : current))
    }, 250)
    return () => clearInterval(timer)
  }, [])
  return (
    <Provider store={getDefaultStore()}>
      <QueryClientProvider client={queryClient}>
      {/* `as any`: nitro-ui-navigation does not re-export the
          NavigationContainerRef type, and @react-navigation/core is only a
          transitive dep. The ref object itself is typed in
          src/hooks/use-destination-nav.ts (navigationRef). */}
      <View key={themeKey} layout={{ flex: 1 }} style={{ background: palette.ground }}>
      {/* Splash until startup data loaded + minimum beat elapsed (mobile
          parity). Syncs mount with the navigator afterwards. */}
      {!ready ? <SplashScreen /> : null}
      {ready ? (
        <>
          <ZakatReminderSync />
          <StateNisabSync />
          <PaymentReminderSync />
          <BackupForegroundSync />
          <PrivacySync />
          <TransactionCaptureSync />
          <ServerMirrorSync />
          <OfflineBanner />
        </>
      ) : null}
      {ready ? (
      <NavigationContainer ref={navigationRef as any}>
        <Stack.Navigator
          initialRouteName="Tabs"
          screenOptions={({ navigation }) => ({
            headerShown: false,
            // Android hardware back: installed only while an overlay back
            // interceptor is registered (see hasOverlayBack above) —
            // consume one first, else goBack(). With no handler installed
            // nitro-ui-navigation restores the native action: pop on
            // pushed screens, system exit at the root (Tabs) instead of
            // the old always-installed handler swallowing Back there.
            onAndroidBackPress: hasOverlayBack
              ? () => {
                  if (!consumeBackInterceptor()) navigation.goBack()
                }
              : undefined,
          })}
        >
          <Stack.Screen name="Tabs" component={Tabs} />
          <Stack.Screen name="DockSettings" component={DockSettingsScreen} />
          <Stack.Screen name="HomePushed" component={HomeScreen} />
          <Stack.Screen name="ActivityPushed" component={TransactionsScreen} />
          <Stack.Screen name="CommitmentPushed" component={CommitmentsScreen} />
          <Stack.Screen name="ReportsPushed" component={ReportsScreen} />
          <Stack.Screen name="GoalsPushed" component={GoalsScreen} />
          <Stack.Screen name="ZakatPushed" component={ZakatScreen} />
          <Stack.Screen name="RemindersPushed" component={RemindersScreen} />
          <Stack.Screen name="VaultPushed" component={VaultScreen} />
          <Stack.Screen name="TaxPushed" component={TaxScreen} />
          <Stack.Screen name="ThemePushed" component={ThemeScreen} />
          <Stack.Screen name="ThemeCustom" component={ThemeCustomScreen} />
          <Stack.Screen name="BackupPushed" component={BackupScreen} />
          <Stack.Screen name="AssetDetail" component={AssetDetailScreen} />
          <Stack.Screen name="LiabilityDetail" component={LiabilityDetailScreen} />
        </Stack.Navigator>
      </NavigationContainer>
      ) : null}
      {ready && needsSignIn ? <ServerSignInGate /> : null}
      <ThemeVeil />
      </View>
      </QueryClientProvider>
    </Provider>
  )
}
