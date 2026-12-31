import { useEffect, useRef, useState, type ComponentType } from 'react'
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query'
import { Provider, getDefaultStore, useAtom, useAtomValue, useSetAtom } from 'jotai'
import { createStackNavigator, NavigationContainer } from 'nitro-ui-navigation'
import { View } from 'nitro-ui-renderer'
import { palette } from './constants/palette'
import { applyPalette, syncCssVariables } from './constants/themes'
import { normalizeDockSlots } from './constants/destinations'
import { navigateToAssetDetail, navigateToDestination, navigateToLiabilityDetail, navigationRef } from './hooks/use-destination-nav'
import { addDeepLinkListener, getInitialDeepLink, parseDeepLink } from './platform/deep-links'
import { QuickAddSheet, type QuickAddMode } from './components/silver/quick-add'
import { Dock, MORE_TAB } from './components/silver/dock'
import { sheetOpenCountAtom } from './components/silver/sheet-host'
import { PushedScreen, TabScreen } from './components/silver/screen-mode'
import { dockSlotsAtom } from './state/dock.state'
import { getDockSlots, getThemeSettings } from './local/ui-settings-service'
import { customThemeAtom, themeIdAtom, themeReopen } from './state/theme.state'
import { purgeLegacyDataSourceKey, shouldShowSignInGate } from './local/data-source'
import { initServerSession, onServerSessionChange } from './local/server-session'
import { hydrateQueryCacheFromMirror } from './services/mirror-hydrate'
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
import { CalculatorOverlay } from './components/calculator/calculator-overlay'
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
//   Tabs is a custom switcher (see Tabs() below): it renders the twins of
//   the pinned dock slots (in slot order) + More over the ported Dock,
//   selected by the `screen` route param.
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

const Stack = createStackNavigator<RootStackRoutes>()

// Dock-driven tab twins: destination id -> tab route + screen component
// (the same component as its pushed stack twin below). `title` is the
// destination's short label (mobile dock parity). Keep route names in
// sync with TAB_ROUTE_BY_DESTINATION_ID in src/hooks/use-destination-nav.ts.
// The native tab-bar icons that used to live here (SF Symbols / Android
// SVGs) are gone with the native tab bar: components/silver/dock.tsx
// renders mobile's Ionicons-style glyphs itself.
type TabTwin = {
  route: Exclude<keyof TabRoutes, 'More'>
  component: ComponentType<any>
  title: string
}

const TAB_TWIN_BY_DESTINATION_ID: Record<string, TabTwin> = {
  home: { route: 'Home', component: HomeScreen, title: 'Home' },
  activity: { route: 'Activity', component: TransactionsScreen, title: 'Activity' },
  commitment: { route: 'Commitment', component: CommitmentsScreen, title: 'Commitment' },
  reports: { route: 'Reports', component: ReportsScreen, title: 'Reports' },
  goals: { route: 'Goals', component: GoalsScreen, title: 'Goals' },
  zakat: { route: 'Zakat', component: ZakatScreen, title: 'Zakat' },
  reminders: { route: 'Reminders', component: RemindersScreen, title: 'Reminders' },
  vault: { route: 'Vault', component: VaultScreen, title: 'Vault' },
  tax: { route: 'Tax', component: TaxScreen, title: 'Tax' },
  theme: { route: 'Theme', component: ThemeScreen, title: 'Theme' },
  backup: { route: 'Backup', component: BackupScreen, title: 'Backup' },
}

function componentForTabRoute(route: string): ComponentType<any> {
  if (route === MORE_TAB) return MoreScreen
  const twin = Object.values(TAB_TWIN_BY_DESTINATION_ID).find((t) => t.route === route)
  return twin?.component ?? HomeScreen
}

// Pushed-screen wrappers, placed exactly where mobile has them
// (mobile/app/*.tsx): Home/Activity/Commitments/Reports/Zakat/Tax/Theme
// are wrapped in PushedScreen; Goals/Reminders/Vault/Backup (and
// ThemeCustom/DockSettings) are BARE — their screens carry explicit
// onBack/dock props instead. Tab twins are wrapped in TabScreen inside
// Tabs() below, as mobile's app/(tabs)/* routes do.
const PushedHomeScreen = () => (
  <PushedScreen>
    <HomeScreen />
  </PushedScreen>
)
const PushedActivityScreen = () => (
  <PushedScreen>
    <TransactionsScreen />
  </PushedScreen>
)
const PushedCommitmentScreen = () => (
  <PushedScreen>
    <CommitmentsScreen />
  </PushedScreen>
)
const PushedReportsScreen = () => (
  <PushedScreen>
    <ReportsScreen />
  </PushedScreen>
)
const PushedZakatScreen = () => (
  <PushedScreen>
    <ZakatScreen />
  </PushedScreen>
)
const PushedTaxScreen = () => (
  <PushedScreen>
    <TaxScreen />
  </PushedScreen>
)
const PushedThemeScreen = () => (
  <PushedScreen>
    <ThemeScreen />
  </PushedScreen>
)
// QueryClientProvider is wired below (mobile parity) so the ported
// services' hooks and the startup sync components can run; most screens
// still call the ported local services directly. Jotai: Provider below is
// bound to the default store (getDefaultStore()), no new store is created.
// Which quick-add form the centre "+" starts on per tab (mobile dock.tsx
// ADD_MODE, keyed by nitro tab route name).
const ADD_MODE: Record<string, QuickAddMode> = {
  Home: 'asset',
  Activity: 'transaction',
  Commitment: 'commitment',
  Goals: 'goal',
}

// Tab shell: mobile's Dock as the only tab bar. Investigated wiring routes
// (nitro-ui-navigation 0.6.0 types + docs): createBottomTabNavigator's
// NavigatorProps have no custom `tabBar` prop, TabNavigationOptions has
// no tabBarStyle/visibility option (title/icon/badge/lazy only), and the
// NavigationTabs native spec exposes no hide API — so the native bar
// cannot be replaced or hidden through the navigator, and an overlay
// Dock sibling would still sit under the iOS UITabBar. The working route
// is this custom switcher: Tabs is a plain stack screen that renders the
// active tab twin (TabScreen-wrapped, as mobile's (tabs) routes) over
// the ported Dock, keeping visited tabs mounted (hidden) like mobile's
// lazy tab navigator. The external contract is preserved: navigate(
// "Tabs", { screen }) — used by useDestinationNav for pinned destinations,
// deep links and sign-in landing — is read from route params and switches
// the active tab. When the current tab is unpinned (e.g. from
// DockSettings above it) the first slot takes over, as mobile's Dock
// effect does. Known divergence: Android Back at the tab root exits
// instead of mobile's backBehavior="firstRoute" hop to the first tab.
function Tabs(props: { route?: { params?: { screen?: string } } }) {
  const sheetOpenCount = useAtomValue(sheetOpenCountAtom)
  const rawSlots = useAtomValue(dockSlotsAtom)
  // normalizeDockSlots guarantees 3 distinct known ids (defaults otherwise),
  // so empty/invalid slots can never produce an empty bar.
  const slots = normalizeDockSlots(rawSlots)
  const slotKey = slots.join(',')
  const twins = slots
    .map((id) => TAB_TWIN_BY_DESTINATION_ID[id])
    .filter((twin): twin is TabTwin => twin !== undefined)
  const pinned = twins.length > 0 ? twins : [TAB_TWIN_BY_DESTINATION_ID.home]
  const [activeRoute, setActiveRoute] = useState<string>(pinned[0].route)
  const [visited, setVisited] = useState<string[]>([pinned[0].route])
  const [quickAddOpen, setQuickAddOpen] = useState(false)

  const markVisited = (route: string) =>
    setVisited((prev) => (prev.includes(route) ? prev : [...prev, route]))

  // External tab switches (navigate("Tabs", { screen })) arrive as params.
  const paramScreen = props.route?.params?.screen
  useEffect(() => {
    if (!paramScreen) return
    const routes = [...pinned.map((t) => t.route), MORE_TAB]
    if (routes.includes(paramScreen)) {
      setActiveRoute(paramScreen)
      markVisited(paramScreen)
    }
    // pinned is derived from slotKey; re-run when either changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramScreen, slotKey])

  // The current tab was just unpinned: jump to the first slot.
  useEffect(() => {
    const routes = [...pinned.map((t) => t.route), MORE_TAB]
    if (!routes.includes(activeRoute)) {
      const first = pinned[0].route
      setActiveRoute(first)
      markVisited(first)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slotKey, activeRoute])

  const selectTab = (route: string) => {
    setActiveRoute(route)
    markVisited(route)
  }

  return (
    <View layout={{ flex: 1 }}>
      {visited.map((route) => {
        const Component = componentForTabRoute(route)
        const isActive = route === activeRoute
        return (
          <View
            key={route}
            isUserInteractionEnabled={isActive}
            layout={
              isActive
                ? { flex: 1 }
                : { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }
            }
            style={isActive ? undefined : { opacity: 0 }}
          >
            <TabScreen>
              <Component />
            </TabScreen>
          </View>
        )
      })}
      {sheetOpenCount === 0 ? (
        <Dock activeRoute={activeRoute} onTabPress={selectTab} onCentrePress={() => setQuickAddOpen(true)} />
      ) : null}
      <QuickAddSheet
        visible={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        initialMode={ADD_MODE[activeRoute] ?? 'transaction'}
        showSwitcher
      />
    </View>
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
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Keep fresh data on screen across tab switches/remounts; mutations
            // invalidate explicitly when data actually changed.
            staleTime: 30_000,
          },
        },
      }),
  )
  const [themeLoaded, setThemeLoaded] = useState(false)
  const [sourceLoaded, setSourceLoaded] = useState(false)
  // Signed-out is always gated (mobile _layout parity).
  const [needsSignIn, setNeedsSignIn] = useState(false)
  const [themeId, setThemeIdAtom] = useAtom(themeIdAtom)
  const [custom, setCustomAtom] = useAtom(customThemeAtom)
  const setDockSlotsAtom = useSetAtom(dockSlotsAtom)
  const dockSlots = useAtomValue(dockSlotsAtom)
  // Latest dock slots for the session listener below (mount-only effect
  // closure cannot read the atom value directly).
  const dockSlotsRef = useRef(dockSlots)
  dockSlotsRef.current = dockSlots
  const themeKey = themeId === 'custom' ? `custom-${JSON.stringify(custom)}` : themeId
  // Load saved theme before first paint of the navigator tree (mirrors
  // mobile _layout): applyPalette mutates the live JS palette object.
  useEffect(() => {
    const themeLoad = getThemeSettings()
      .then((t) => {
        setCustomAtom(t.custom)
        setThemeIdAtom(t.themeId)
      })
      .catch((err) => console.warn('Failed to load theme', err))
    // Mobile _layout hydrates the dock slots alongside the theme, so the
    // first paint already shows the saved tab bar.
    const dockLoad = getDockSlots()
      .then((slots) => setDockSlotsAtom(normalizeDockSlots(slots)))
      .catch((err) => console.warn('Failed to load tab bar layout', err))
    Promise.all([themeLoad, dockLoad]).finally(() => setThemeLoaded(true))
    // Once: subsequent changes flow through ThemeScreen (apply + persist +
    // atom); remount via themeKey below recolors palette readers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // Whether anyone is signed in must be known before the gate lifts
  // (mirrors mobile _layout): purge the retired mode key, load the server
  // session, then keep `needsSignIn` in step with sign-in/sign-out anywhere
  // in the app. Signing in drops query results fetched for the previous
  // account (resetQueries, as mobile does) and land on the first dock tab
  // via the Tabs route params (mobile navigates to the first slot
  // synchronously here).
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
      .then(async (s) => {
        signedIn = s !== null
        if (signedIn) {
          // Mirror-first paint: seed the query cache before the navigator mounts
          // so the first frame already has the last synced data while queries
          // refetch from the server in the background.
          await hydrateQueryCacheFromMirror(queryClient).catch((err) => console.warn('Failed to hydrate mirror cache', err))
        }
      })
      .catch((err) => console.warn('Failed to load server session', err))
      .finally(() => {
        refreshGate()
        if (live) setSourceLoaded(true)
      })
    const offSession = onServerSessionChange((s) => {
      const wasSignedIn = signedIn
      signedIn = s !== null
      if (s !== null && !wasSignedIn) {
        // Land on the first dock tab before the gate lifts (mobile
        // _layout): switch Tabs to the first slot via route params.
        const firstId = normalizeDockSlots(dockSlotsRef.current)[0]
        const firstRoute = firstId ? TAB_TWIN_BY_DESTINATION_ID[firstId]?.route : undefined
        const nav = navigationRef.current as unknown as {
          isReady?: () => boolean
          navigate?: (name: string, params?: Record<string, unknown>) => void
        } | null
        if (nav && firstRoute && !(typeof nav.isReady === 'function' && !nav.isReady())) {
          nav.navigate?.('Tabs', { screen: firstRoute })
        }
      }
      if (s !== null) {
        // Drop results cached for the signed-out/previous account (mobile
        // _layout parity): resetQueries returns every query to pending AND
        // refetches the active ones, so first paint is the loading state
        // until fresh data lands — not the empty mirror fallback. Runs on
        // every sign-in, incl. an account switch while already signed in.
        void queryClient.resetQueries().catch(() => {})
      }
      refreshGate()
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
  // The branded splash only covers the real startup work (theme, session,
  // mirror hydration) — no artificial minimum hold, so the navigator mounts
  // as soon as those resolve.
  const ready = startupReady
  // Theme reopen (mobile _layout parity): applying a theme remounts the
  // tree on themeKey, which resets navigation to the Tabs root; when the
  // theme screens flagged themeReopen, push the pushed Theme screen again
  // so the user lands back where they applied it. Mobile skips the push
  // when its preserved router state already shows a theme route; NitroUI's
  // remount always resets, so the push is unconditional here (a tab-pinned
  // Theme therefore reopens as its pushed twin — noted divergence).
  useEffect(() => {
    if (!themeReopen.pending) return
    themeReopen.pending = false
    if (!ready) return
    const timer = setTimeout(() => {
      const nav = navigationRef.current as unknown as {
        isReady?: () => boolean
        dispatch?: (action: unknown) => void
        navigate?: (name: string) => void
      } | null
      if (!nav || (typeof nav.isReady === 'function' && !nav.isReady())) return
      if (typeof nav.dispatch === 'function') nav.dispatch({ type: 'PUSH', payload: { name: 'ThemePushed' } })
      else nav.navigate?.('ThemePushed')
    }, 100)
    return () => clearTimeout(timer)
  }, [themeKey, ready])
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
          <Stack.Screen name="HomePushed" component={PushedHomeScreen} />
          <Stack.Screen name="ActivityPushed" component={PushedActivityScreen} />
          <Stack.Screen name="CommitmentPushed" component={PushedCommitmentScreen} />
          <Stack.Screen name="ReportsPushed" component={PushedReportsScreen} />
          <Stack.Screen name="GoalsPushed" component={GoalsScreen} />
          <Stack.Screen name="ZakatPushed" component={PushedZakatScreen} />
          <Stack.Screen name="RemindersPushed" component={RemindersScreen} />
          <Stack.Screen name="VaultPushed" component={VaultScreen} />
          <Stack.Screen name="TaxPushed" component={PushedTaxScreen} />
          <Stack.Screen name="ThemePushed" component={PushedThemeScreen} />
          <Stack.Screen name="ThemeCustom" component={ThemeCustomScreen} />
          <Stack.Screen name="BackupPushed" component={BackupScreen} />
          <Stack.Screen name="AssetDetail" component={AssetDetailScreen} />
          <Stack.Screen name="LiabilityDetail" component={LiabilityDetailScreen} />
        </Stack.Navigator>
      </NavigationContainer>
      ) : null}
      {ready && needsSignIn ? <ServerSignInGate /> : null}
      <ThemeVeil />
      {/* Global floating calculator: last sibling so its FAB/scrim sit above
          all navigation and screen content (hides while a sheet is open). */}
      <CalculatorOverlay active={ready && !needsSignIn} />
      </View>
      </QueryClientProvider>
    </Provider>
  )
}
