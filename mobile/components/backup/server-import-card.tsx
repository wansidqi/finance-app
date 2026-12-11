import { SilverButton } from "@/components/silver/silver-button";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { dataSourceControlsVisible, DataSource, getDataSource, setDataSource } from "@/local/data-source";
import { getDb } from "@/local/db";
import { cacheSeeded, getCachedSeeded, shouldShowDataSourceToggle } from "@/local/seed-state-cache";
import { getLastImportAt } from "@/local/server-import-state";
import { discardOp, FailedOp, listFailedOps, retryFailedOps } from "@/local/sync-outbox";
import { ServerAccountCard, useServerSession } from "@/components/server-auth/server-account-card";
import { createServerCopySafetySnapshot, saveServerOverwriteSnapshot } from "@/services/backup";
import { copyServerDataToDevice, refreshServerMirror, ServerCopyProgress, ServerCopyReport } from "@/services/server-export";
import { downloadServerExport, getSeedState, ImportProgress, ImportReport, previewReplaceImport, runReplaceImport, SeedState, uploadMissingFiles } from "@/services/server-import";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert, Switch, Text, View } from "react-native";

const FAILED_KIND_LABELS: Record<string, string> = {
  createTransaction: "Transaction",
  payLiability: "Payment",
  recordRepeat: "Repeat recording",
  createReceipt: "Receipt",
  createVaultDocument: "Document",
};

const LABELS: Record<string, string> = {
  payment_reminders: "Reminders",
  assets: "Accounts",
  asset_allocations: "Account lines",
  asset_items: "Items",
  asset_value_history: "Value history",
  liabilities: "Commitments & debts",
  liability_payments: "Debt payments",
  recurring_transactions: "Repeats",
  transactions: "Transactions",
  goals: "Goals",
  goal_sources: "Goal sources",
  pending_transactions: "Captured alerts",
  capture_account_rules: "Capture rules",
  receipt_attachments: "Receipts",
  vault_documents: "Documents",
  tax_relief_caps: "Tax relief caps",
  zakat_tracker: "Zakat tracking",
  backup_metadata: "Backup history",
  ui_settings: "Appearance",
  backup_settings: "Backup settings",
  reminder_notification_settings: "Reminder alerts",
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-MY", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}

function summary(report: ImportReport): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = [];
  for (const [name, c] of Object.entries(report.tables)) {
    const bits: string[] = [];
    if (c.imported) bits.push(`${c.imported} ${report.dryRun ? "to add" : "added"}`);
    if (c.already_imported) bits.push(`${c.already_imported} already there`);
    if (c.merged) bits.push(`${c.merged} matched`);
    if (c.skipped) bits.push(`${c.skipped} skipped`);
    if (bits.length) out.push({ label: LABELS[name] ?? name, text: bits.join(", ") });
  }
  for (const [name, n] of Object.entries(report.filesToSend)) {
    if (n) out.push({ label: LABELS[name] ?? name, text: `${n} to upload` });
  }
  return out;
}

/**
 * Data-source switch and "move this phone's data" tools. Shown in every build;
 * the server address itself is fixed by the build (EXPO_PUBLIC_DATA_API_URL)
 * or DEFAULT_SERVER_URL — there is no address UI.
 */
export function ServerImportCard() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<"import" | "replacePreview" | "replace" | "copy" | null>(null);
  const [seeded, setSeeded] = useState<SeedState | null>(null);
  const [localHasData, setLocalHasData] = useState<boolean | null>(null);
  const [replaceStep, setReplaceStep] = useState<string | null>(null);
  const [filesResult, setFilesResult] = useState<string | null>(null);
  const [safetyFile, setSafetyFile] = useState<string | null>(null);
  const [copyStep, setCopyStep] = useState<ServerCopyProgress | null>(null);
  const [copyReport, setCopyReport] = useState<ServerCopyReport | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastAt, setLastAt] = useState<string | null>(null);
  const [failedOps, setFailedOps] = useState<FailedOp[]>([]);
  const [failedBusy, setFailedBusy] = useState<"retry" | number | null>(null);
  const [source, setSource] = useState<DataSource>("device");
  const session = useServerSession();

  useEffect(() => {
    getLastImportAt().then(setLastAt).catch(() => {});
    getDataSource().then(setSource).catch(() => {});
    // Last-known seeded flag from this phone, so an offline launch keeps the
    // seeded (no-toggle) UI instead of falling back to the switch.
    getCachedSeeded()
      .then((v) => {
        if (v !== null) setSeeded({ seeded: v, source_id: null, seeded_at: null });
      })
      .catch(() => {});
    (async () => {
      const db = await getDb();
      const row = await db.getFirstAsync<{ n: number }>(
        "SELECT (SELECT COUNT(*) FROM assets) + (SELECT COUNT(*) FROM transactions) + (SELECT COUNT(*) FROM liabilities) AS n",
      );
      setLocalHasData((row?.n ?? 0) > 0);
    })().catch(() => setLocalHasData(false));
  }, []);

  useEffect(() => {
    listFailedOps().then(setFailedOps).catch(() => {});
  }, [source]);

  useEffect(() => {
    if (!session) return; // keep the cached seeded flag: signed-out/offline must not resurrect the toggle
    let live = true;
    getSeedState()
      .then((s) => {
        if (!live) return;
        setSeeded(s);
        void cacheSeeded(s.seeded);
      })
      .catch(() => {
        // Offline: keep whatever the cache gave us.
      });
    return () => {
      live = false;
    };
  }, [session]);

  if (!dataSourceControlsVisible()) return null;

  const onToggle = async (useServer: boolean) => {
    const next: DataSource = useServer ? "server" : "device";
    await setDataSource(next);
    setSource(next);
    haptic.success();
    if (useServer) refreshServerMirror().catch(() => {});
  };

  const reloadFailedOps = async () => {
    try {
      setFailedOps(await listFailedOps());
    } catch {
      // The section just keeps showing what it had.
    }
  };

  const onRetryFailed = async () => {
    setFailedBusy("retry");
    try {
      await retryFailedOps();
      haptic.success();
    } catch {
      haptic.error();
    } finally {
      setFailedBusy(null);
      await reloadFailedOps();
    }
  };

  const onDiscardOp = async (id: number) => {
    setFailedBusy(id);
    try {
      await discardOp(id);
    } catch {
      haptic.error();
    } finally {
      setFailedBusy(null);
      await reloadFailedOps();
    }
  };

  const onUploadMissingFiles = async () => {
    setBusy("import");
    setError(null);
    setFilesResult(null);
    setProgress(null);
    try {
      const r = await uploadMissingFiles(setProgress);
      setFilesResult(
        `Uploaded ${r.receiptsUploaded} receipt(s) and ${r.vaultUploaded} document(s); ${r.alreadyThere} already on the server${r.skippedTooBig ? `; ${r.skippedTooBig} skipped (over 10 MB)` : ""}.`,
      );
      haptic.success();
    } catch (err: any) {
      haptic.error();
      setError(`${err?.message ?? "Upload failed"} Files already uploaded stay uploaded; run it again to continue.`);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const onPreviewReplace = async () => {
    setBusy("replacePreview");
    setError(null);
    try {
      setReport(await previewReplaceImport());
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Preview failed");
    } finally {
      setBusy(null);
    }
  };

  const runReplace = async () => {
    setBusy("replace");
    setError(null);
    setProgress(null);
    setReplaceStep("Saving a copy of the server's current data on this phone...");
    try {
      const report = await runReplaceImport(async () => saveServerOverwriteSnapshot(await downloadServerExport()), setProgress);
      setReport(report);
      setSafetyFile(report.safetyFile);
      setSeeded((await getSeedState().catch(() => null)) ?? { seeded: true, source_id: null, seeded_at: new Date().toISOString() });
      void cacheSeeded(true);
      setLastAt(await getLastImportAt());
      haptic.success();
      // Mirror the just-seeded server copy (with server ids) back down.
      refreshServerMirror().catch(() => {});
    } catch (err: any) {
      haptic.error();
      setError(
        `${err?.message ?? "Replace failed"} Nothing is replaced if saving that copy failed. Files that did not upload can be re-sent with "Upload missing files".`,
      );
    } finally {
      setBusy(null);
      setProgress(null);
      setReplaceStep(null);
    }
  };

  const onReplaceFromPhone = () => {
    Alert.alert(
      "Replace server data with this phone's?",
      "Everything on this phone will replace what is on the server. A copy of the server's current data is saved on this phone first, and nothing changes if that fails. Afterwards the server is the master copy and this cannot be done again.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Replace", style: "destructive", onPress: runReplace },
      ],
    );
  };

  const runCopy = async () => {
    setBusy("copy");
    setCopyError(null);
    setCopyReport(null);
    setCopyStep(null);
    try {
      setCopyReport(await copyServerDataToDevice(createServerCopySafetySnapshot, setCopyStep));
      setLastAt(await getLastImportAt());
      // Every screen's cached data is stale now.
      await queryClient.invalidateQueries();
      haptic.success();
    } catch (err: any) {
      haptic.error();
      setCopyError(`${err?.message ?? "Copy failed"} This phone's data was not changed.`);
    } finally {
      setBusy(null);
      setCopyStep(null);
    }
  };

  const onCopyFromServer = () => {
    Alert.alert(
      "Replace this phone's data?",
      "Everything on this phone (accounts, transactions, commitments, goals, reminders, receipts, documents, zakat) will be replaced by what is on the server. A copy of this phone's data is kept first. Appearance, backup settings and Drive backups are not touched. Afterwards, do not move this phone's data to the server again: it would add copies.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Replace", style: "destructive", onPress: runCopy },
      ],
    );
  };

  const copyRows = copyReport
    ? Object.entries(copyReport.tables)
        .filter(([name, n]) => n > 0 || (copyReport.replaced[name] ?? 0) > 0)
        .map(([name, n]) => ({ label: LABELS[name] ?? name, text: `${n} now, ${copyReport.replaced[name] ?? 0} before` }))
    : [];

  const rows = report ? summary(report) : [];
  const showToggle = shouldShowDataSourceToggle(seeded?.seeded ?? null, localHasData);

  const rule = { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft };
  const head = "font-sans-semibold text-[17px] leading-6 text-ink-bright";
  const rowHead = "font-sans-semibold text-[15px] leading-5 text-ink";
  const sub = "mt-1 font-sans text-[14px] leading-5 text-ink-soft";
  const note = "mt-1.5 font-sans text-[13px] leading-[18px] text-ink-soft";
  const resultRow = "mt-0.5 flex-row justify-between gap-3";
  const resultLabel = "flex-1 font-sans text-[14px] leading-5 text-ink-soft";
  const resultValue = "font-sans text-[14px] leading-5 text-ink";

  return (
    <>
      <Text className={`${head} mb-3 mt-7`}>Data server</Text>
      {/* One hairline group on the ground, like Settings above — no plates competing with Google Drive. */}
      <View
        style={{
          borderTopWidth: 1,
          borderBottomWidth: 1,
          borderTopColor: palette.hairlineSoft,
          borderBottomColor: palette.hairlineSoft,
        }}
      >
        <View className="py-3.5" style={rule}>
          {!showToggle ? (
            <>
              <Text className={rowHead}>Data source</Text>
              <Text className={sub}>
                {seeded?.seeded
                  ? "Server — your data lives on the data server; this phone keeps a synced copy in SQLite for offline use."
                  : source === "server"
                    ? "Server — nothing seeded yet. Sign in below, then seed to move this phone's data up."
                    : "This phone (SQLite) — empty for now. Sign in below and seed to move data when you have some."}
              </Text>
              <Text className={note}>
                Every screen reads and writes the data server when online. Theme, Drive backup and payment-alert
                capture stay on this phone.
              </Text>
            </>
          ) : (
            <>
              <View className="flex-row items-center justify-between">
                <View className="flex-1 pr-3">
                  <Text className={rowHead}>Data source (temporary)</Text>
                  <Text className={sub}>
                    {source === "server"
                      ? "Server — switch back to this phone's own data"
                      : "This phone (SQLite) — switch to the data server"}
                  </Text>
                </View>
                <Switch
                  value={source === "server"}
                  onValueChange={onToggle}
                  trackColor={{ false: palette.trackOff, true: palette.verdigris }}
                  thumbColor={palette.ink}
                  accessibilityLabel={source === "server" ? "Server" : "This phone (SQLite)"}
                />
              </View>
              <Text className={note}>
                On Server, every screen reads and writes the data server and this phone&apos;s own data is left
                untouched. Theme, Drive backup and payment-alert capture stay on this phone.
              </Text>
            </>
          )}
        </View>

        <ServerAccountCard />

        {failedOps.length > 0 ? (
          <View className="py-3.5" style={rule}>
            <Text className={rowHead}>Failed to sync</Text>
            <Text className={sub}>
              These changes are saved on this phone, but the server refused them. Retry sends them again with the
              same ids, so nothing is applied twice; discard drops the queued change for good.
            </Text>
            {failedOps.map((op) => (
              <View key={op.id} className="mt-3">
                <View className="flex-row items-center justify-between gap-3">
                  <Text className="flex-1 font-sans-semibold text-[14px] leading-5 text-ink">
                    {FAILED_KIND_LABELS[op.kind] ?? op.kind}
                  </Text>
                  <SilverButton
                    label={failedBusy === op.id ? "Discarding..." : "Discard"}
                    variant="text"
                    onPress={() => onDiscardOp(op.id)}
                    disabled={failedBusy !== null}
                  />
                </View>
                {op.last_error ? (
                  <Text className="mt-0.5 font-sans text-[13px] leading-[18px] text-ember">{op.last_error}</Text>
                ) : null}
              </View>
            ))}
            <View className="mt-3.5 flex-row flex-wrap items-center gap-3">
              <SilverButton
                label={failedBusy === "retry" ? "Retrying..." : "Retry all"}
                variant="secondary"
                onPress={onRetryFailed}
                disabled={failedBusy !== null}
              />
            </View>
          </View>
        ) : null}

        <View className="py-3.5" style={rule}>
          <Text className={rowHead}>Move this phone&apos;s data to the server</Text>
          {seeded?.seeded ? (
            <Text className={sub}>
              Done{seeded.seeded_at ? ` on ${formatDateTime(seeded.seeded_at)}` : ""} — this phone&apos;s data replaced
              the server, which is now the master copy. This phone mirrors it; refresh the copy with &quot;Copy server
              data to this phone&quot; below.
            </Text>
          ) : (
            <Text className={sub}>
              One-time move: everything on this phone replaces what is on the server. A copy of the server&apos;s
              current data is saved on this phone first, and nothing changes if that fails. Afterwards the server is
              master and this cannot be done again. Your data stays on this phone too.
            </Text>
          )}
          {lastAt ? (
            <Text className="mt-1.5 font-sans text-[13px] leading-[18px] text-ink-faint">Last moved {formatDateTime(lastAt)}</Text>
          ) : null}

          {session && seeded?.seeded ? (
            <View className="mt-3.5 flex-row flex-wrap items-center gap-3">
              <SilverButton
                label={busy === "import" ? "Sending..." : "Upload missing files"}
                variant="text"
                onPress={onUploadMissingFiles}
                disabled={busy !== null}
              />
            </View>
          ) : null}

          {session && seeded && !seeded.seeded ? (
            <View className="mt-3.5 flex-row flex-wrap items-center gap-3">
              <SilverButton
                label={busy === "replacePreview" ? "Checking..." : "Preview"}
                variant="text"
                onPress={onPreviewReplace}
                disabled={busy !== null}
              />
              <SilverButton
                label={busy === "replace" ? "Replacing..." : "Replace server data"}
                onPress={onReplaceFromPhone}
                disabled={busy !== null}
              />
            </View>
          ) : null}

          {replaceStep ? (
            <Text className="mt-3 font-sans text-[14px] leading-5 text-ink">{replaceStep}</Text>
          ) : null}
          {filesResult ? (
            <Text className="mt-1 font-sans text-[13px] leading-[18px] text-ink-soft">{filesResult}</Text>
          ) : null}
          {safetyFile ? (
            <Text className="mt-1 font-sans text-[13px] leading-[18px] text-ink-faint">
              The server&apos;s previous data was saved on this phone as {safetyFile} first.
            </Text>
          ) : null}

          {progress ? (
            <Text className="mt-3 font-sans text-[14px] leading-5 text-ink">
              {LABELS[progress.table] ?? progress.table}: {progress.done} of {progress.total}
            </Text>
          ) : null}

          {error ? <Text className="mt-3 font-sans text-ember text-[14px] leading-5">{error}</Text> : null}

          {report ? (
            <View className="mt-3.5" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
              <Text className="mt-3 font-sans-semibold text-[14px] leading-5 text-ink">
                {report.dryRun ? "Preview (nothing was changed)" : "Done"}
              </Text>
              {rows.length === 0 ? (
                <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft">Nothing to move.</Text>
              ) : (
                rows.map((r) => (
                  <View key={r.label} className={resultRow}>
                    <Text className={resultLabel}>{r.label}</Text>
                    <Text className={resultValue}>{r.text}</Text>
                  </View>
                ))
              )}
              {report.warningsTotal > 0 ? (
                <Text className="mt-3 font-sans text-[13px] leading-5 text-ink-soft">
                  {report.warningsTotal} note{report.warningsTotal === 1 ? "" : "s"}, for example: {report.warnings[0]}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>

        <View className="py-3.5">
          <Text className={rowHead}>Copy server data to this phone</Text>
          <Text className={sub}>
            Replaces this phone&apos;s data with what is on the server. A copy of this phone&apos;s data is kept first, and
            nothing changes if anything fails. Appearance, backup settings and Drive backups stay as they are.
          </Text>
          {session ? (
            <View className="mt-3.5 flex-row items-center gap-3">
              <SilverButton
                label={busy === "copy" ? "Copying..." : "Copy to this phone"}
                variant="secondary"
                onPress={onCopyFromServer}
                disabled={busy !== null}
              />
            </View>
          ) : null}
          {copyStep ? (
            <Text className="mt-3 font-sans text-[14px] leading-5 text-ink">
              {copyStep.step === "snapshot"
                ? "Keeping a copy of this phone's data..."
                : copyStep.step === "write"
                  ? `Writing ${LABELS[copyStep.table ?? ""] ?? copyStep.table}...`
                  : copyStep.table
                    ? `Downloading ${LABELS[copyStep.table] ?? copyStep.table}...`
                    : "Downloading from the server..."}
            </Text>
          ) : null}
          {copyError ? <Text className="mt-3 font-sans text-ember text-[14px] leading-5">{copyError}</Text> : null}
          {copyReport ? (
            <View className="mt-3.5" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
              <Text className="mt-3 font-sans-semibold text-[14px] leading-5 text-ink">Done</Text>
              {copyRows.map((r) => (
                <View key={r.label} className={resultRow}>
                  <Text className={resultLabel}>{r.label}</Text>
                  <Text className={resultValue}>{r.text}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </>
  );
}
