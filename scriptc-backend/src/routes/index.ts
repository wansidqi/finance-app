import { Router } from "../shared/http";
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

// The only place feature routers are mounted. First match wins, in this order.
export const apiRouter = new Router();

apiRouter.mount("/assets", assetsRouter);
apiRouter.mount("/liabilities", liabilitiesRouter);
apiRouter.mount("/transactions", transactionsRouter);
apiRouter.mount("/recurring", recurringRouter);
apiRouter.mount("/goals", goalsRouter);
// nisab is mounted at /zakat (backend-v2 wire compat: /api/zakat/nisab-states) and must come
// before the zakat feature router so "/nisab-states" is not captured by zakat's "/:id".
apiRouter.mount("/zakat", nisabRouter);
apiRouter.mount("/zakat", zakatRouter);
apiRouter.mount("/reminders", remindersRouter);
apiRouter.mount("/receipts", receiptsRouter);
apiRouter.mount("/vault", vaultRouter);
apiRouter.mount("/tax-relief", taxReliefRouter);
apiRouter.mount("/capture", captureRouter);
apiRouter.mount("/backup", backupRouter);
apiRouter.mount("/ui-settings", uiSettingsRouter);
apiRouter.mount("/reports", reportsRouter);
apiRouter.mount("/import", importRouter);
apiRouter.mount("/export", exportRouter);
