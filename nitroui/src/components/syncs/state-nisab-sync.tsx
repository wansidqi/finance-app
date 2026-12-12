import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { resolveNisab } from "@/local/nisab-resolver";
import { getAllStateNisabRates } from "@/local/nisab-state-sync-service";
import { detectAndStoreLocation, getStoredLocation } from "@/local/state-location-service";
import { notifyIfNisabChanged } from "@/services/nisab-notifications";

/**
 * Runs per-state nisab location detection + the changed-nisab notification
 * check app-wide on every cold launch, independent of whether the user ever
 * opens the Zakat Tracker tab — mirrors `ZakatReminderSync`'s rationale.
 * Location detection itself only ever runs once automatically (first
 * launch with no stored location); after that it's a foreground,
 * user-initiated action from the Zakat Tracker screen (e.g. after moving
 * states), same as the OS never re-prompting for a permission it already
 * has an answer for. Re-scraping/re-fetching the actual nisab figures is no
 * longer this app's job at all — backend keeps those cached and
 * refreshed on its own, so this just reads whatever it currently has.
 *
 * Port note: verbatim from mobile (components/zakat/state-nisab-sync.tsx);
 * runs once on mount (guarded by `ran`), no AppState involved.
 */
export function StateNisabSync() {
  const ran = useRef(false);
  const queryClient = useQueryClient();

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;

    const refreshScreens = () => {
      queryClient.invalidateQueries({ queryKey: ["zakat-categories"] });
      queryClient.invalidateQueries({ queryKey: ["zakat-state-nisab-rates"] });
    };

    (async () => {
      // The home screen renders from cached/persisted/static rates; start the
      // network refresh now (in parallel with location detection, which can
      // wait on a permission prompt) and re-render once fresh rates land.
      const ratesRefresh = getAllStateNisabRates().then(refreshScreens);

      const existing = await getStoredLocation();
      if (!existing) {
        await detectAndStoreLocation();
      }

      await ratesRefresh;
      const resolved = await resolveNisab();
      await notifyIfNisabChanged(resolved);
      refreshScreens();
    })().catch((err) => console.warn("State nisab sync failed", err));
  }, [queryClient]);

  return null;
}
