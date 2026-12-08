import { pruneCaptureLog } from "@/local/pending-transaction-service";
import { addCaptureListener, captureHealth, captureMode, reconnectListener } from "@/modules/transaction-capture";
import { invalidateTransactionQueries } from "@/services/transaction";
import { ingestCapturedEvents } from "@/services/transaction-capture";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * Records captured payments as transactions on launch, whenever the app comes
 * back to the foreground (iOS shortcut runs and Android alerts that arrived
 * while it was closed), and live on Android as alerts land. On Android it also
 * re-binds the alert listener when access is on but the system dropped it (an
 * app update, a battery manager), so capture doesn't silently stop.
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
        .catch((err) => console.warn("Failed to sync captured payments", err));
    };

    heal();
    sync();
    pruneCaptureLog().catch(() => {});

    const appState = AppState.addEventListener("change", (status) => {
      if (status === "active") {
        heal();
        sync();
      }
    });
    const live = addCaptureListener(sync);
    return () => {
      appState.remove();
      live?.remove();
    };
  }, [queryClient]);

  return null;
}
