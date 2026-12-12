import { getDestination } from "@/constants/destinations";
import { dockSlotsAtom } from "@/state/dock.state";
import { getDefaultStore, useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";

/**
 * NitroUI port of mobile/hooks/use-destination-nav.ts (expo-router).
 *
 * Same exported API as mobile: `useDestinationNav()` -> `{ home, open, back }`.
 *
 * Semantics preserved:
 * - `open(id)`: a pinned destination (id in `dockSlotsAtom`) that has a tab
 *   twin in the current Tab navigator is opened by switching tabs
 *   (`navigate('Tabs', { screen })` on the root stack); anything else is
 *   pushed onto the root stack (no tab bar), like mobile's `router.push`.
 * - `home()`: the first pinned slot ("home" in spirit, even if the user has
 *   moved Home off the first slot), falling back to the Home tab.
 * - `back()`: pops the root stack when possible, otherwise goes home --
 *   mobile: `router.canGoBack() ? router.back() : home()`.
 *
 * NitroUI divergence: the Tab navigator in App.tsx registers the tab twins
 * of the currently pinned dock slots (plus More, always last), remounting
 * when the slots change. Every destination now has a tab twin route name in
 * TAB_ROUTE_BY_DESTINATION_ID, but a twin only exists in the live navigator
 * while its destination is pinned -- `open()` therefore still checks the
 * slots before switching tabs, and otherwise falls through to the pushed
 * stack route.
 *
 * Implementation: everything goes through the module-level `navigationRef`
 * (wired to `NavigationContainer`'s ref in App.tsx), because
 * `nitro-ui-navigation` exports no singleton router and screen navigation
 * props cannot reach the root stack from tab screens reliably. The ref type
 * is structural: nitro-ui-navigation does not re-export React Navigation's
 * `NavigationContainerRef` type, and `@react-navigation/core` is only a
 * transitive dependency of nitro-ui-navigation (not resolvable from src/).
 */

// ---------------------------------------------------------------------------
// Route names. Keep in sync with the navigators/param lists in src/App.tsx:
//   Tab routes:    one twin per destination, named after its id capitalized
//                  (home->Home, activity->Activity, commitment->Commitment,
//                  reports->Reports, goals->Goals, zakat->Zakat,
//                  reminders->Reminders, vault->Vault, tax->Tax,
//                  theme->Theme, backup->Backup), mirroring the mobile tab
//                  names (index, transactions, liability, tab-reports,
//                  tab-goals, zakat-tracker, tab-reminders, tab-vault,
//                  tab-tax, tab-theme, tab-backup)
//                  More (always last; has no Destination entry)
//   Pushed twins:  <DestinationId>Pushed, one per DESTINATIONS entry,
//                  mirroring mobile's `href` stack screens:
//                  home->/home, activity->/activity, commitment->/commitments,
//                  reports->/reports, goals->/goals, zakat->/zakat,
//                  reminders->/reminders, vault->/document-vault,
//                  tax->/tax-relief, theme->/theme, backup->/backup
// ---------------------------------------------------------------------------

export type TabRouteName =
  | "Home"
  | "Activity"
  | "Commitment"
  | "Reports"
  | "Goals"
  | "Zakat"
  | "Reminders"
  | "Vault"
  | "Tax"
  | "Theme"
  | "Backup"
  | "More";

export type PushedRouteName =
  | "HomePushed"
  | "ActivityPushed"
  | "CommitmentPushed"
  | "ReportsPushed"
  | "GoalsPushed"
  | "ZakatPushed"
  | "RemindersPushed"
  | "VaultPushed"
  | "TaxPushed"
  | "ThemePushed"
  | "BackupPushed";

/**
 * Destination id -> Tab route. Every destination has a tab twin; the live
 * Tab navigator only registers the twins of the pinned dock slots (see the
 * header note), so `open()`/`navigateHomeWithSlots()` gate tab switches on
 * the current slots.
 */
export const TAB_ROUTE_BY_DESTINATION_ID: Record<string, TabRouteName> = {
  home: "Home",
  activity: "Activity",
  commitment: "Commitment",
  reports: "Reports",
  goals: "Goals",
  zakat: "Zakat",
  reminders: "Reminders",
  vault: "Vault",
  tax: "Tax",
  theme: "Theme",
  backup: "Backup",
};

/** Destination id -> pushed root-stack route (mobile `href` equivalent). */
export const PUSHED_ROUTE_BY_DESTINATION_ID: Record<string, PushedRouteName> = {
  home: "HomePushed",
  activity: "ActivityPushed",
  commitment: "CommitmentPushed",
  reports: "ReportsPushed",
  goals: "GoalsPushed",
  zakat: "ZakatPushed",
  reminders: "RemindersPushed",
  vault: "VaultPushed",
  tax: "TaxPushed",
  theme: "ThemePushed",
  backup: "BackupPushed",
};

// ---------------------------------------------------------------------------
// Root navigation ref (imperative access outside components, e.g. services).
// `nitro-ui-navigation`'s NavigationContainer accepts a `ref`
// (docs/navigation/components/navigation-container.md), which App.tsx binds
// to this object.
// ---------------------------------------------------------------------------

export interface AppNavigationRef {
  navigate: (name: string, params?: Record<string, unknown>) => void;
  dispatch: (action: unknown) => void;
  goBack: () => void;
  canGoBack: () => boolean;
  isReady?: () => boolean;
}

export const navigationRef: { current: AppNavigationRef | null } = { current: null };

function readyNavigation(): AppNavigationRef | null {
  const nav = navigationRef.current;
  if (!nav) return null;
  if (typeof nav.isReady === "function" && !nav.isReady()) return null;
  return nav;
}

/** Push onto the root stack. Mirrors mobile `router.push(href)` semantics. */
function pushRoute(name: string, params?: Record<string, unknown>): boolean {
  const nav = readyNavigation();
  if (!nav) return false;
  if (typeof nav.dispatch === "function") {
    // StackActions.push shape from @react-navigation/routers (verified in the
    // installed version): { type: 'PUSH', payload: { name, params } }.
    nav.dispatch({ type: "PUSH", payload: { name, params } });
  } else {
    nav.navigate(name, params);
  }
  return true;
}

function navigateToTab(tab: TabRouteName): boolean {
  const nav = readyNavigation();
  if (!nav) return false;
  // Nested-navigator navigate: root stack route "Tabs" -> tab screen.
  nav.navigate("Tabs", { screen: tab });
  return true;
}

function navigateHomeWithSlots(slots: string[]): void {
  const firstId = slots[0];
  const firstTab = firstId ? TAB_ROUTE_BY_DESTINATION_ID[firstId] : undefined;
  if (firstTab) {
    navigateToTab(firstTab);
    return;
  }
  const firstPushed = firstId ? PUSHED_ROUTE_BY_DESTINATION_ID[firstId] : undefined;
  if (firstPushed) {
    pushRoute(firstPushed);
    return;
  }
  navigateToTab("Home");
}

function openDestination(id: string, slots: string[]): void {
  const destination = getDestination(id);
  if (!destination) return;
  const tab = TAB_ROUTE_BY_DESTINATION_ID[id];
  if (tab && slots.includes(id)) {
    navigateToTab(tab);
    return;
  }
  const pushed = PUSHED_ROUTE_BY_DESTINATION_ID[id];
  if (pushed) pushRoute(pushed);
}

function goBackWithSlots(slots: string[]): void {
  const nav = readyNavigation();
  if (!nav) return;
  if (nav.canGoBack()) nav.goBack();
  else navigateHomeWithSlots(slots);
}

// ---------------------------------------------------------------------------
// Imperative API for non-component callers (services). Dock slots are read
// from the jotai default store -- the same store App.tsx binds via
// <Provider store={getDefaultStore()}>.
// ---------------------------------------------------------------------------

/** Imperative `open(id)`: pinned tab twin -> switch tab, else push. */
export function navigateToDestination(id: string): void {
  openDestination(id, getDefaultStore().get(dockSlotsAtom));
}

/** Imperative `home()`: first pinned slot, falling back to the Home tab. */
export function navigateHome(): void {
  navigateHomeWithSlots(getDefaultStore().get(dockSlotsAtom));
}

/** Imperative `back()`: pop the root stack, else go home. */
export function goBack(): void {
  goBackWithSlots(getDefaultStore().get(dockSlotsAtom));
}

/** Push the AssetDetail stack route ({ id: string }); detail screen is a placeholder for now. */
export function navigateToAssetDetail(id: string | number): void {
  pushRoute("AssetDetail", { id: String(id) });
}

/** Push the LiabilityDetail stack route ({ id: string }); detail screen is a placeholder for now. */
export function navigateToLiabilityDetail(id: string | number): void {
  pushRoute("LiabilityDetail", { id: String(id) });
}

// ---------------------------------------------------------------------------
// Hook API -- identical shape to mobile/hooks/use-destination-nav.ts.
// Usable from components and from other hooks (e.g. the delete mutations in
// services/asset.ts + services/liability.ts, exactly as in mobile).
// ---------------------------------------------------------------------------

export function useDestinationNav() {
  const slots = useAtomValue(dockSlotsAtom);

  const home = useCallback(() => {
    navigateHomeWithSlots(slots);
  }, [slots]);

  const open = useCallback(
    (id: string) => {
      openDestination(id, slots);
    },
    [slots],
  );

  /** Back to wherever the screen was opened from; the first tab when there is no history. */
  const back = useCallback(() => {
    goBackWithSlots(slots);
  }, [slots]);

  return useMemo(() => ({ home, open, back }), [home, open, back]);
}
