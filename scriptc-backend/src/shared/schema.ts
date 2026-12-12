import type { TableDef } from "./crud";
import { assetsTable } from "../features/assets/assets.model";
import { assetAllocationsTable } from "../features/assets/assets.model";
import { assetItemsTable } from "../features/assets/assets.model";
import { assetValueHistoryTable } from "../features/assets/assets.model";
import { liabilitiesTable } from "../features/liabilities/liabilities.model";
import { liabilityPaymentsTable } from "../features/liabilities/liabilities.model";
import { transactionsTable } from "../features/transactions/transactions.model";
import { recurringTransactionsTable } from "../features/recurring/recurring.model";
import { goalsTable } from "../features/goals/goals.model";
import { goalSourcesTable } from "../features/goals/goals.model";
import { zakatTrackerTable } from "../features/zakat/zakat.model";
import { paymentRemindersTable } from "../features/reminders/reminders.model";
import { reminderNotificationSettingsTable } from "../features/reminders/reminders.model";
import { receiptAttachmentsTable } from "../features/receipts/receipts.model";
import { vaultDocumentsTable } from "../features/vault/vault.model";
import { lhdnSyncStateTable, taxReliefCapsTable } from "../features/tax-relief/tax-relief.model";
import { pendingTransactionsTable } from "../features/capture/capture.model";
import { captureAccountRulesTable } from "../features/capture/capture.model";
import { backupMetadataTable } from "../features/backup/backup.model";
import { backupSettingsTable } from "../features/backup/backup.model";
import { uiSettingsTable } from "../features/ui-settings/ui-settings.model";
import { dataSeedStateTable, importMapTable } from "../features/import/import.model";
import { syncDedupTable } from "../features/sync/sync.model";
import { authFailuresTable, authLoginCodesTable, authSessionsTable, usersTable } from "../features/auth/auth.model";
import { nisabMetaTable, nisabStateRatesTable } from "../features/nisab/nisab.model";
import { userDevicesTable } from "../features/devices/devices.model";

// Every table the API owns. No foreign keys: the device schema has none either, and
// rows are scoped by user_id, so ids are only meaningful per user.
export const allTables: TableDef[] = [
  assetsTable,
  assetAllocationsTable,
  assetItemsTable,
  assetValueHistoryTable,
  liabilitiesTable,
  liabilityPaymentsTable,
  transactionsTable,
  recurringTransactionsTable,
  goalsTable,
  goalSourcesTable,
  zakatTrackerTable,
  paymentRemindersTable,
  reminderNotificationSettingsTable,
  receiptAttachmentsTable,
  vaultDocumentsTable,
  taxReliefCapsTable,
  lhdnSyncStateTable,
  pendingTransactionsTable,
  captureAccountRulesTable,
  backupMetadataTable,
  backupSettingsTable,
  uiSettingsTable,
  nisabStateRatesTable,
  nisabMetaTable,
  importMapTable,
  dataSeedStateTable,
  syncDedupTable,
  usersTable,
  authSessionsTable,
  authLoginCodesTable,
  authFailuresTable,
  userDevicesTable,
];
