import { IconButton } from "@/components/silver/icon-button";
import { useScreenMode } from "@/components/silver/screen-mode";

/**
 * The two "+" buttons each mean one thing everywhere:
 * - the dock's centre "+" opens the shared quick add popup (with the switcher),
 *   on the current page's form when quick add has one;
 * - a header "+" opens only the page's own form.
 * A page pinned to the tab bar normally drops its header "+", since the dock's
 * "+" opens the same form. Pages whose form is not in quick add (reminders,
 * documents) pass `keepInTab`, so their own form stays reachable as a tab.
 */
export function PageAddButton({ label, onPress, keepInTab }: { label: string; onPress: () => void; keepInTab?: boolean }) {
  const mode = useScreenMode();
  if (mode === "tab" && !keepInTab) return null;
  return <IconButton icon="add" label={label} onPress={onPress} />;
}
