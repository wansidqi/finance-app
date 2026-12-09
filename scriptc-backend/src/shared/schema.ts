import type { TableDef } from "./crud";
import { assetsTable } from "../features/assets/assets.model";
import { liabilitiesTable } from "../features/liabilities/liabilities.model";
import { transactionsTable } from "../features/transactions/transactions.model";
import { recurringTransactionsTable } from "../features/recurring/recurring.model";
import { goalsTable } from "../features/goals/goals.model";
import { zakatTrackerTable } from "../features/zakat/zakat.model";
import { paymentRemindersTable } from "../features/reminders/reminders.model";
import { receiptAttachmentsTable } from "../features/receipts/receipts.model";
import { vaultDocumentsTable } from "../features/vault/vault.model";
import { taxReliefCapsTable } from "../features/tax-relief/tax-relief.model";
import { pendingTransactionsTable } from "../features/capture/capture.model";
import { captureAccountRulesTable } from "../features/capture/capture.model";
import { backupMetadataTable } from "../features/backup/backup.model";
import { uiSettingsTable } from "../features/ui-settings/ui-settings.model";
import { nisabMetaTable, nisabStateRatesTable } from "../features/nisab/nisab.model";

// Every table the API owns. Order matters only if foreign keys are added later.
export const allTables: TableDef[] = [
  assetsTable,
  liabilitiesTable,
  transactionsTable,
  recurringTransactionsTable,
  goalsTable,
  zakatTrackerTable,
  paymentRemindersTable,
  receiptAttachmentsTable,
  vaultDocumentsTable,
  taxReliefCapsTable,
  pendingTransactionsTable,
  captureAccountRulesTable,
  backupMetadataTable,
  uiSettingsTable,
  nisabStateRatesTable,
  nisabMetaTable,
];
