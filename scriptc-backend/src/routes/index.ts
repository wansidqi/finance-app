import { Router } from "../shared/http";
import { protect } from "../shared/auth";
import { authRouter } from "../features/auth/auth.routes";
import { assetsRouter } from "../features/assets/assets.routes";
import { liabilitiesRouter } from "../features/liabilities/liabilities.routes";
import { transactionsRouter } from "../features/transactions/transactions.routes";
import { recurringRouter } from "../features/recurring/recurring.routes";
import { goalsRouter } from "../features/goals/goals.routes";
import { zakatRouter } from "../features/zakat/zakat.routes";
import { remindersRouter } from "../features/reminders/reminders.routes";
import { receiptsRouter } from "../features/receipts/receipts.routes";
import { vaultRouter } from "../features/vault/vault.routes";
import { taxReliefRouter } from "../features/tax-relief/tax-relief.routes";
import { captureRouter } from "../features/capture/capture.routes";
import { backupRouter } from "../features/backup/backup.routes";
import { uiSettingsRouter } from "../features/ui-settings/ui-settings.routes";
import { reportsRouter } from "../features/reports/reports.routes";
import { importRouter } from "../features/import/import.routes";
import { exportRouter } from "../features/import/export.routes";
import { nisabRouter } from "../features/nisab/nisab.routes";
import { devicesRouter } from "../features/devices/devices.routes";

// The only place feature routers are mounted. First match wins, in this order.
// Every data router is wrapped in protect(): a session key is required. Open: /auth (how a key is
// obtained) and the nisab rates (public figures; the refresh has its own admin secret).
export const apiRouter = new Router();

apiRouter.mount("/auth", authRouter);

apiRouter.mount("/assets", protect(assetsRouter));
apiRouter.mount("/liabilities", protect(liabilitiesRouter));
apiRouter.mount("/transactions", protect(transactionsRouter));
apiRouter.mount("/recurring", protect(recurringRouter));
apiRouter.mount("/goals", protect(goalsRouter));
// nisab is mounted at /zakat (backend-v2 wire compat: /api/zakat/nisab-states) and must come
// before the zakat feature router so "/nisab-states" is not captured by zakat's "/:id".
apiRouter.mount("/zakat", nisabRouter);
apiRouter.mount("/zakat", protect(zakatRouter));
apiRouter.mount("/reminders", protect(remindersRouter));
apiRouter.mount("/receipts", protect(receiptsRouter));
apiRouter.mount("/vault", protect(vaultRouter));
apiRouter.mount("/tax-relief", protect(taxReliefRouter));
apiRouter.mount("/capture", protect(captureRouter));
apiRouter.mount("/backup", protect(backupRouter));
apiRouter.mount("/ui-settings", protect(uiSettingsRouter));
apiRouter.mount("/reports", protect(reportsRouter));
apiRouter.mount("/import", protect(importRouter));
apiRouter.mount("/export", protect(exportRouter));
apiRouter.mount("/devices", protect(devicesRouter));
