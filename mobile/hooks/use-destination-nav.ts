import { getDestination, tabHref } from "@/constants/destinations";
import { dockSlotsAtom } from "@/state/dock.state";
import { useRouter } from "expo-router";
import { useAtomValue } from "jotai";
import { useCallback, useMemo } from "react";

/**
 * Navigation that respects the user's tab bar layout: a pinned destination is
 * a tab, anything else is a pushed screen, and "home" is the first pinned slot
 * (Home itself may have been moved to More).
 */
export function useDestinationNav() {
  const router = useRouter();
  const slots = useAtomValue(dockSlotsAtom);

  const home = useCallback(() => {
    const first = getDestination(slots[0]);
    router.navigate(tabHref(first?.tab ?? "index"));
  }, [router, slots]);

  const open = useCallback(
    (id: string) => {
      const d = getDestination(id);
      if (!d) return;
      if (slots.includes(id)) router.navigate(tabHref(d.tab));
      else router.push(d.href);
    },
    [router, slots],
  );

  /** Back to wherever the screen was opened from; the first tab when there is no history. */
  const back = useCallback(() => {
    if (router.canGoBack()) router.back();
    else home();
  }, [router, home]);

  return useMemo(() => ({ home, open, back }), [home, open, back]);
}
