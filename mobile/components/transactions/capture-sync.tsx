import { pruneCaptureLog } from "@/local/pending-transaction-service";
import { addCaptureListener, captureMode } from "@/modules/transaction-capture";
import { invalidateTransactionQueries } from "@/services/transaction";
import { ingestCapturedEvents } from "@/services/transaction-capture";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * Records captured payments as transactions on launch, whenever the app comes
 * back to the foreground (iOS shortcut runs and Android alerts that arrived
 * while it was closed), and live on Android as alerts land.
 */
export function TransactionCaptureSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!captureMode()) return;

    const sync = () => {
      ingestCapturedEvents()
        .then((recorded) => {
          if (recorded > 0) invalidateTransactionQueries(queryClient);
        })
        .catch((err) => console.warn("Failed to sync captured payments", err));
    };

    sync();
    pruneCaptureLog().catch(() => {});

    const appState = AppState.addEventListener("change", (status) => {
      if (status === "active") sync();
    });
    const live = addCaptureListener(sync);
    return () => {
      appState.remove();
      live?.remove();
    };
  }, [queryClient]);

  return null;
}
