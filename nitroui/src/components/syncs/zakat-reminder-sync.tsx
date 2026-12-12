import { useEffect } from "react";
import { useGetZakatCategories } from "@/services/zakat";
import { syncZakatReminders } from "@/services/zakat-notifications";

/**
 * Keeps zakat due-date reminders in sync app-wide, independent of whether
 * the Zakat Tracker screen happens to be mounted — otherwise reminders
 * would only ever get (re)scheduled if the user specifically visited that
 * tab during the session.
 *
 * Port note: verbatim from mobile (components/zakat/reminder-sync.tsx).
 * Needs a QueryClientProvider above it (wired in App.tsx); like mobile,
 * re-runs only when the zakat-categories query data changes.
 */
export function ZakatReminderSync() {
  const { data: zakatData } = useGetZakatCategories();

  useEffect(() => {
    if (!zakatData) return;
    syncZakatReminders(zakatData).catch((err) =>
      console.warn("Failed to sync zakat reminders", err),
    );
  }, [zakatData]);

  return null;
}
