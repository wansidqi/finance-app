import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { pruneCaptureLog } from "@/local/pending-transaction-service";
import {
  addCaptureListener,
  captureHealth,
  captureMode,
  reconnectListener,
} from "@/transaction-capture";
import { ingestCapturedEvents } from "@/services/transaction-capture";
import { isOfflineError } from "@/local/remote/offline";
import { invalidateTransactionQueries } from "@/services/transaction";
import { addAppStateListener } from "@/platform/app-state";

/**
 * Records captured payments as transactions on launch and live on Android
 * as alerts land. On Android it also re-binds the alert listener when access
 * is on but the system dropped it (an app update, a battery manager), so
 * capture doesn't silently stop.
 *
 * Whenever the app returns to the foreground (`AppState` "active") the
 * heal+sync+prune routine runs again, covering alerts captured while the
 * app was closed.
 *
 * Port note: `modules/transaction-capture` becomes `@/transaction-capture`
 * (the ported wrapper over the `app-transactioncapture` Nitro module).
 */
export function TransactionCaptureSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!captureMode()) return;

    const heal = () => {
      if (captureHealth() === "disconnected") reconnectListener();
    };

    const sync = () => {
      ingestCapturedEvents()
        .then((recorded) => {
          if (recorded > 0) invalidateTransactionQueries(queryClient);
        })
        .catch((err) => {
          // Offline/signed-out (status 0) is the designed deferral: events stay
          // queued and the next foreground sync retries — not a failure to warn on.
          if (!isOfflineError(err)) console.warn("Failed to sync captured payments", err);
        });
    };

    const catchUp = () => {
      heal();
      sync();
      pruneCaptureLog().catch(() => {});
    };

    catchUp();

    const appState = addAppStateListener((status) => {
      if (status === "active") catchUp();
    });
    const live = addCaptureListener(sync);
    return () => {
      appState.remove();
      live?.remove();
    };
  }, [queryClient]);

  return null;
}
