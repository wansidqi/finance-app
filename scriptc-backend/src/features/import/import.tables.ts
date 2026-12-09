import type { TableDef } from "../../shared/crud";
import { assetsTable, assetAllocationsTable, assetItemsTable, assetValueHistoryTable } from "../assets/assets.model";
import { liabilitiesTable, liabilityPaymentsTable } from "../liabilities/liabilities.model";
import { transactionsTable } from "../transactions/transactions.model";
import { recurringTransactionsTable } from "../recurring/recurring.model";
import { goalsTable, goalSourcesTable } from "../goals/goals.model";
import { zakatTrackerTable } from "../zakat/zakat.model";
import { paymentRemindersTable, reminderNotificationSettingsTable } from "../reminders/reminders.model";
import { receiptAttachmentsTable } from "../receipts/receipts.model";
import { vaultDocumentsTable } from "../vault/vault.model";
import { taxReliefCapsTable } from "../tax-relief/tax-relief.model";
import { pendingTransactionsTable, captureAccountRulesTable } from "../capture/capture.model";
import { backupMetadataTable, backupSettingsTable } from "../backup/backup.model";
import { uiSettingsTable } from "../ui-settings/ui-settings.model";

/** A column holding another table's device id, rewritten to the server id on import. */
export interface Ref {
  col: string;
  to: string;
  /** A row whose required reference has no match is skipped; an optional one becomes null. */
  required: boolean;
}

export interface Spec {
  table: TableDef;
  refs: Ref[];
}

const r = (col: string, to: string, required: boolean): Ref => ({ col, to, required });

// Parents before children: each table's references only point at earlier entries.
export const SPECS: Spec[] = [
  { table: paymentRemindersTable, refs: [] },
  { table: assetsTable, refs: [] },
  { table: assetAllocationsTable, refs: [r("asset_id", "assets", true)] },
  { table: assetItemsTable, refs: [r("asset_id", "assets", true)] },
  { table: assetValueHistoryTable, refs: [r("asset_id", "assets", true)] },
  { table: liabilitiesTable, refs: [r("reminder_id", "payment_reminders", false), r("pay_from_asset_id", "assets", false)] },
  { table: liabilityPaymentsTable, refs: [r("liability_id", "liabilities", true)] },
  { table: recurringTransactionsTable, refs: [r("allocation_id", "asset_allocations", false), r("to_allocation_id", "asset_allocations", false)] },
  {
    table: transactionsTable,
    refs: [
      r("allocation_id", "asset_allocations", false),
      r("to_allocation_id", "asset_allocations", false),
      r("liability_id", "liabilities", false),
      r("recurring_id", "recurring_transactions", false),
    ],
  },
  { table: goalsTable, refs: [] },
  { table: goalSourcesTable, refs: [r("goal_id", "goals", true), r("allocation_id", "asset_allocations", true)] },
  { table: pendingTransactionsTable, refs: [r("transaction_id", "transactions", false)] },
  { table: captureAccountRulesTable, refs: [r("allocation_id", "asset_allocations", true), r("asset_id", "assets", false)] },
  { table: receiptAttachmentsTable, refs: [r("transaction_id", "transactions", true)] },
  { table: vaultDocumentsTable, refs: [] },
  { table: taxReliefCapsTable, refs: [] },
  { table: zakatTrackerTable, refs: [] },
  { table: backupMetadataTable, refs: [] },
];

/** One row per user on the device (id = 1); applied once, never overwriting later server edits. */
export const SINGLETONS: TableDef[] = [uiSettingsTable, backupSettingsTable, reminderNotificationSettingsTable];

/** Device tables that are caches or device state, not user data. Accepted and ignored. */
export const IGNORED = ["hijri_cache", "nisab_cache", "nisab_state_rates", "nisab_state_sync_state", "nisab_rates_cache", "user_location", "lhdn_sync_state"];
