import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { Plate } from "@/components/silver/plate";
import { SilverButton } from "@/components/silver/silver-button";
import { SwitchRow } from "@/components/silver/switch-row";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import {
  checkServer,
  dataSourceControlsVisible,
  DataSource,
  getDataSource,
  getServerUrl,
  ServerUrlError,
  setDataSource,
  setServerUrl,
} from "@/local/data-source";
import { getLastImportAt } from "@/local/server-import-state";
import { ServerAccountCard, useServerSession } from "@/components/server-auth/server-account-card";
import { rediscoverServer } from "@/local/server-discovery";
import { createServerCopySafetySnapshot } from "@/services/backup";
import { copyServerDataToDevice, ServerCopyProgress, ServerCopyReport } from "@/services/server-export";
import { ImportProgress, ImportReport, previewImport, runImport } from "@/services/server-import";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";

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
 * TEMPORARY data-source switch, server address and "move this phone's data" tools.
 * Shown in the development and server builds only.
 */
export function ServerImportCard() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<"preview" | "import" | "copy" | null>(null);
  const [copyStep, setCopyStep] = useState<ServerCopyProgress | null>(null);
  const [copyReport, setCopyReport] = useState<ServerCopyReport | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastAt, setLastAt] = useState<string | null>(null);
  const [source, setSource] = useState<DataSource>("device");
  const [address, setAddress] = useState("");
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [check, setCheck] = useState<{ ok: boolean; message: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [finding, setFinding] = useState<string | null>(null);
  const session = useServerSession();

  useEffect(() => {
    getLastImportAt().then(setLastAt).catch(() => {});
    getDataSource().then(setSource).catch(() => {});
    getServerUrl()
      .then((u) => {
        setSavedUrl(u);
        setAddress(u ?? "");
      })
      .catch(() => {});
  }, []);

  if (!dataSourceControlsVisible()) return null;

  /** Saves the typed address, then calls /health on it. Returns the saved address or null. */
  const saveAddress = async (): Promise<string | null> => {
    try {
      const url = await setServerUrl(address);
      setSavedUrl(url);
      setAddress(url ?? "");
      return url;
    } catch (err: any) {
      haptic.error();
      setCheck({ ok: false, message: err instanceof ServerUrlError ? err.message : "Could not save the address." });
      return null;
    }
  };

  const onTest = async () => {
    setChecking(true);
    setCheck(null);
    const url = await saveAddress();
    if (url) {
      const result = await checkServer(url);
      setCheck(result);
      if (result.ok) haptic.success();
      else haptic.error();
    }
    setChecking(false);
  };

  const onFind = async () => {
    setFinding("Looking for the server...");
    setCheck(null);
    const url = await rediscoverServer({ force: true, onProgress: (net) => setFinding(`Looking on ${net}...`) }).catch(() => null);
    setFinding(null);
    if (url) {
      setSavedUrl(url);
      setAddress(url);
      setCheck({ ok: true, message: `Found the server at ${url.replace(/^https?:\/\//, "")}.` });
      haptic.success();
    } else {
      setCheck({ ok: false, message: "No server found. Check that it is running, the firewall allows port 3000, and the phone is on the same Wi-Fi." });
      haptic.error();
    }
  };

  const onToggle = async (useServer: boolean) => {
    const next: DataSource = useServer ? "server" : "device";
    if (next === "server" && !savedUrl) {
      setCheck({ ok: false, message: "Enter and test the server address first." });
      return;
    }
    await setDataSource(next);
    setSource(next);
    haptic.success();
  };

  const onPreview = async () => {
    setBusy("preview");
    setError(null);
    try {
      setReport(await previewImport());
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Preview failed");
    } finally {
      setBusy(null);
    }
  };

  const onImport = async () => {
    setBusy("import");
    setError(null);
    setProgress(null);
    try {
      setReport(await runImport(setProgress));
      setLastAt(await getLastImportAt());
      haptic.success();
    } catch (err: any) {
      haptic.error();
      setError(`${err?.message ?? "Import failed"} Nothing is lost; run it again to continue.`);
    } finally {
      setBusy(null);
      setProgress(null);
    }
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

  return (
    <>
      <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright mb-3 mt-7">Data server</Text>
      <Plate>
        <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Data source (temporary)</Text>
        <Text className="mt-1 mb-3 font-sans text-[14px] leading-5 text-ink-soft">
          On Server, every screen reads and writes the data server and this phone&apos;s own data is left untouched. Theme,
          Drive backup and payment-alert capture stay on this phone. Use your computer&apos;s IP address; localhost on a
          phone means the phone itself.
        </Text>
        <SwitchRow
          title={source === "server" ? "Server" : "This phone (SQLite)"}
          description={source === "server" ? "Switch back to this phone's own data" : "Switch to the data server"}
          value={source === "server"}
          onValueChange={onToggle}
        />
        <Text className={`${labelClass} mt-4`}>Server address</Text>
        <TextInput
          value={address}
          onChangeText={setAddress}
          placeholder="192.168.100.117:3000"
          placeholderTextColor={palette.inkFaint}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          className={fieldClass}
        />
        <View className="mt-3 flex-row items-center gap-3">
          <SilverButton
            label={checking ? "Testing..." : "Save & test"}
            variant="secondary"
            onPress={onTest}
            disabled={checking || finding !== null}
          />
          <SilverButton
            label={finding ?? "Find server"}
            variant="secondary"
            onPress={onFind}
            disabled={checking || finding !== null}
          />
        </View>
        {check ? (
          <Text className={`mt-2 font-sans text-[14px] leading-5 ${check.ok ? "text-ink" : "text-ember"}`}>
            {check.message}
          </Text>
        ) : null}
      </Plate>

      <ServerAccountCard />

      <Plate className="mt-4">
        <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Move this phone&apos;s data to the server</Text>
        <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft">
          Copies everything on this phone to your data server account. It is safe to run again: anything already moved
          is not added twice. Your data stays on this phone too.
        </Text>
        {!session ? <Text className="mt-2 font-sans text-[13px] leading-5 text-ember">Sign in above first.</Text> : null}
        {lastAt ? (
          <Text className="mt-2 font-sans text-[13px] leading-5 text-ink-soft">Last moved {formatDateTime(lastAt)}</Text>
        ) : null}

        <View className="mt-4 flex-row flex-wrap items-center gap-3">
          <SilverButton
            label={busy === "preview" ? "Checking..." : "Preview"}
            variant="secondary"
            onPress={onPreview}
            disabled={busy !== null || !session}
          />
          <SilverButton
            label={busy === "import" ? "Moving..." : "Move data"}
            onPress={onImport}
            disabled={busy !== null || !session}
          />
        </View>

        {progress ? (
          <Text className="mt-3 font-sans text-[14px] leading-5 text-ink">
            {LABELS[progress.table] ?? progress.table}: {progress.done} of {progress.total}
          </Text>
        ) : null}

        {error ? <Text className="mt-3 font-sans text-ember text-[14px] leading-5">{error}</Text> : null}

        {report ? (
          <View className="mt-4" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
            <Text className="mt-3 font-sans-semibold text-[14px] leading-5 text-ink">
              {report.dryRun ? "Preview (nothing was changed)" : "Done"}
            </Text>
            {rows.length === 0 ? (
              <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft">Nothing to move.</Text>
            ) : (
              rows.map((r) => (
                <View key={r.label} className="mt-1 flex-row justify-between">
                  <Text className="font-sans text-[14px] leading-5 text-ink">{r.label}</Text>
                  <Text className="font-sans text-[14px] leading-5 text-ink-soft">{r.text}</Text>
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
      </Plate>

      <Plate className="mt-4">
        <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Copy server data to this phone</Text>
        <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft">
          Replaces this phone&apos;s data with what is on the server. A copy of this phone&apos;s data is kept first, and
          nothing changes if anything fails. Appearance, backup settings and Drive backups stay as they are.
        </Text>
        {!session ? <Text className="mt-2 font-sans text-[13px] leading-5 text-ember">Sign in above first.</Text> : null}
        <View className="mt-4 flex-row items-center gap-3">
          <SilverButton
            label={busy === "copy" ? "Copying..." : "Copy to this phone"}
            variant="secondary"
            onPress={onCopyFromServer}
            disabled={busy !== null || !session}
          />
        </View>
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
          <View className="mt-4" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
            <Text className="mt-3 font-sans-semibold text-[14px] leading-5 text-ink">Done</Text>
            {copyRows.map((r) => (
              <View key={r.label} className="mt-1 flex-row justify-between">
                <Text className="font-sans text-[14px] leading-5 text-ink">{r.label}</Text>
                <Text className="font-sans text-[14px] leading-5 text-ink-soft">{r.text}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </Plate>
    </>
  );
}
