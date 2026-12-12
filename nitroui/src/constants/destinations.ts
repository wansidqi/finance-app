// NitroUI port: icon names are plain strings (Ionicons glyphMap type and
// expo-router Href have no NitroUI equivalents yet; route table is rebuilt
// in the UI phase). Values are unchanged Ionicons names.
type IconName = string;
type Href = string;

/**
 * Every place the dock or the More page can take the user. Each destination
 * exists twice: as `tab`, a route inside `app/(tabs)` used while it is pinned
 * to the tab bar, and as `href`, a pushed stack screen (back button, no bar)
 * used when it is opened from More.
 */
export type Destination = {
  id: string;
  /** Full name, used on the More page and the tab bar settings. */
  label: string;
  /** Short name that fits under a dock icon. */
  short: string;
  hint: string;
  icon: IconName;
  iconFocused: IconName;
  /** Route name inside app/(tabs). */
  tab: string;
  /** Pushed version of the same screen. */
  href: Href;
};

export const DESTINATIONS: Destination[] = [
  { id: "home", label: "Home", short: "Home", hint: "Net worth and accounts", icon: "home-outline", iconFocused: "home", tab: "index", href: "/home" },
  {
    id: "activity",
    label: "Activity",
    short: "Activity",
    hint: "Income and spending",
    icon: "swap-horizontal-outline",
    iconFocused: "swap-horizontal",
    tab: "transactions",
    href: "/activity",
  },
  {
    id: "commitment",
    label: "Commitments",
    short: "Commitment",
    hint: "Loans and recurring payments",
    icon: "card-outline",
    iconFocused: "card",
    tab: "liability",
    href: "/commitments",
  },
  {
    id: "reports",
    label: "Reports",
    short: "Reports",
    hint: "Monthly spending, income and savings",
    icon: "pie-chart-outline",
    iconFocused: "pie-chart",
    tab: "tab-reports",
    href: "/reports",
  },
  {
    id: "goals",
    label: "Savings goals",
    short: "Goals",
    hint: "Targets backed by your account balances",
    icon: "flag-outline",
    iconFocused: "flag",
    tab: "tab-goals",
    href: "/goals",
  },
  {
    id: "zakat",
    label: "Zakat Tracker",
    short: "Zakat",
    hint: "Nisab, haul and what is due",
    icon: "moon-outline",
    iconFocused: "moon",
    tab: "zakat-tracker",
    href: "/zakat",
  },
  {
    id: "reminders",
    label: "Reminders",
    short: "Reminders",
    hint: "Payments and zakat dates",
    icon: "notifications-outline",
    iconFocused: "notifications",
    tab: "tab-reminders",
    href: "/reminders",
  },
  {
    id: "vault",
    label: "Document vault",
    short: "Vault",
    hint: "Receipts and private documents",
    icon: "lock-closed-outline",
    iconFocused: "lock-closed",
    tab: "tab-vault",
    href: "/document-vault",
  },
  { id: "tax", label: "Tax relief", short: "Tax", hint: "LHDN relief tracking", icon: "receipt-outline", iconFocused: "receipt", tab: "tab-tax", href: "/tax-relief" },
  {
    id: "theme",
    label: "Theme",
    short: "Theme",
    hint: "Choose the app colours",
    icon: "color-palette-outline",
    iconFocused: "color-palette",
    tab: "tab-theme",
    href: "/theme",
  },
  {
    id: "backup",
    label: "Backup and settings",
    short: "Backup",
    hint: "Encrypted backup and preferences",
    icon: "settings-outline",
    iconFocused: "settings",
    tab: "tab-backup",
    href: "/backup",
  },
];

export const DOCK_SLOT_COUNT = 3;
// Activity lives in More; the Home account cards link to it ("View all transactions").
export const DEFAULT_DOCK_SLOTS = ["home", "goals", "commitment"];

const BY_ID = new Map(DESTINATIONS.map((d) => [d.id, d]));

export function getDestination(id: string): Destination | undefined {
  return BY_ID.get(id);
}

/** URL of a tab route, e.g. "index" -> "/(tabs)", "tab-goals" -> "/(tabs)/tab-goals". */
export function tabHref(tab: string): Href {
  return (tab === "index" ? "/(tabs)" : `/(tabs)/${tab}`) as Href;
}

/** Tab route names for the pinned slots, in bar order. */
export function pinnedTabs(slots: string[]): string[] {
  return slots.map((id) => BY_ID.get(id)?.tab).filter((t): t is string => !!t);
}

/** Exactly DOCK_SLOT_COUNT known, distinct ids; anything else falls back to the default. */
export function normalizeDockSlots(value: unknown): string[] {
  if (!Array.isArray(value)) return [...DEFAULT_DOCK_SLOTS];
  const ids = value.filter((v): v is string => typeof v === "string" && BY_ID.has(v));
  if (ids.length !== DOCK_SLOT_COUNT || new Set(ids).size !== DOCK_SLOT_COUNT) return [...DEFAULT_DOCK_SLOTS];
  return ids;
}

export function parseDockSlots(json: string | null | undefined): string[] {
  if (!json) return [...DEFAULT_DOCK_SLOTS];
  try {
    return normalizeDockSlots(JSON.parse(json));
  } catch {
    return [...DEFAULT_DOCK_SLOTS];
  }
}
