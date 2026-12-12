import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import {
  useBackupNow,
  useBackupSettings,
  useConnectGoogleDrive,
  useDisconnectGoogleDrive,
  useUpdateBackupSettings,
} from "@/services/backup-hooks";
import { downloadServerData } from "@/services/server-export";
import { Ionicons } from "@expo/vector-icons";
import { Directory, File, Paths } from "expo-file-system";
import { useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { Alert, ScrollView, Switch, Text, TouchableOpacity, View } from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { ServerImportCard } from "./server-import-card";
import { DevTools } from "@/components/dev/dev-tools";
import { AllDevTools } from "@/components/dev/all-dev-tools";
import { RecoveryKeyModal } from "./recovery-key-modal";
import { RestoreModal } from "./restore-modal";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function Backup() {
  const router = useRouter();
  const { data: settings } = useBackupSettings();
  const { mutateAsync: connect, isPending: isConnecting } = useConnectGoogleDrive();
  const { mutateAsync: disconnect, isPending: isDisconnecting } = useDisconnectGoogleDrive();
  const { mutateAsync: updateSettings } = useUpdateBackupSettings();
  const { mutateAsync: runBackupNow, isPending: isBackingUp } = useBackupNow();

  const { error, isVisible, hideError, showError } = useErrorModal();
  const [restoreVisible, setRestoreVisible] = useState(false);
  const [recoveryVisible, setRecoveryVisible] = useState(false);
  const [serverBackupBusy, setServerBackupBusy] = useState(false);
  const [serverBackupPath, setServerBackupPath] = useState<string | null>(null);

  const isConnected = !!settings?.google_account_email;

  // Delight moment: after a successful backup the "last backup" line settles
  // from accent to ink. 1 = settled (ink), also the resting state on mount.
  const settle = useSharedValue(1);
  const lastBackupStyle = useAnimatedStyle(() => ({
    color: interpolateColor(settle.value, [0, 1], [palette.verdigrisLt, palette.inkBright]),
  }));

  const handleConnect = async () => {
    try {
      await connect();
    } catch (err: any) {
      showError({ message: err?.message ?? "Failed to connect Google Drive" });
    }
  };

  const handleDisconnect = async () => {
    try {
      await disconnect();
    } catch (err: any) {
      showError({ message: err?.message ?? "Failed to disconnect Google Drive" });
    }
  };

  const handleBackupNow = async () => {
    try {
      await runBackupNow();
      haptic.success();
      settle.value = 0;
      settle.value = withTiming(1, { duration: duration.focal, easing: easeOut });
    } catch (err: any) {
      haptic.error();
      showError({ message: err?.message ?? "Backup failed" });
    }
  };

  // User-initiated only: download the account's full server export (all tables,
  // receipt/vault files included as base64) to a JSON file on this phone, then
  // offer it through the share sheet so it can be saved outside the app.
  const handleDownloadServerBackup = async () => {
    setServerBackupBusy(true);
    try {
      const tables = await downloadServerData();
      const dir = new Directory(Paths.document, "server-backups");
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const file = new File(dir, `server-backup-${stamp}.json`);
      if (file.exists) file.delete();
      file.write(JSON.stringify({ exported_at: new Date().toISOString(), tables }));
      setServerBackupPath(file.uri);
      haptic.success();
      let shared = false;
      try {
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(file.uri, { mimeType: "application/json", dialogTitle: "Download server backup" });
          shared = true;
        }
      } catch {
        shared = false;
      }
      if (!shared) {
        Alert.alert("Server backup saved", `Saved to ${file.uri}`);
      }
    } catch (err: any) {
      haptic.error();
      showError({ message: err?.message ?? "Server backup download failed" });
    } finally {
      setServerBackupBusy(false);
    }
  };

  const handleToggleAutoBackup = async (value: boolean) => {
    haptic.select();
    try {
      await updateSettings({ auto_backup_enabled: value });
    } catch (err: any) {
      showError({ message: err?.message ?? "Failed to update setting" });
    }
  };

  const handleToggleEncryption = async (value: boolean) => {
    haptic.select();
    try {
      await updateSettings({ encryption_enabled: value });
    } catch (err: any) {
      showError({ message: err?.message ?? "Failed to update setting" });
    }
  };

  const switchTrack = { false: palette.trackOff, true: palette.verdigris };

  const rule = { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft };
  const head = "font-sans-semibold text-[17px] leading-6 text-ink-bright";
  const rowHead = "font-sans-semibold text-[15px] leading-5 text-ink";
  const sub = "mt-1 font-sans text-[14px] leading-5 text-ink-soft";
  // Google Drive backup is retired in favour of server-first (server is the master,
  // SQLite is the mirror). Flip to true to bring this whole section back.
  const showDriveBackup = false;
  // Server backup download is hidden: server-first sync/mirror already keeps
  // this phone in step with the server, so a manual JSON export is only an
  // escape hatch. Flip to true to bring this section back.
  const showServerBackup = false;

  return (
    <ScreenFrame
      title="Backup & restore"
      onBack={() => router.back()}
      dock={false}
      right={
        <DevTools>
          <AllDevTools />
        </DevTools>
      }
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      >
        {showDriveBackup && (
          <>
            {/* Status first, as plain text — no container competing with the plate below. */}
            <Text className="font-sans-medium text-[14px] leading-5 text-ink-soft">Last backup</Text>
        <Animated.Text className="mt-0.5 font-sans-semibold text-[22px] leading-7" style={lastBackupStyle}>
          {settings?.last_backup_at ? formatDateTime(settings.last_backup_at) : "Never"}
        </Animated.Text>
        <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft">
          {isConnected ? "Stored in your own Google Drive." : "Connect Google Drive to back up your data."}
        </Text>
        {settings?.last_backup_status === "FAILED" && (
          <Text className="mt-2 font-sans text-[14px] leading-5 text-ember">
            Last attempt failed: {settings.last_backup_error}
          </Text>
        )}

        {/* Google Drive: the one plate on this screen. */}
        <Text className={`${head} mb-3 mt-7`}>Google Drive</Text>
        <Plate>
          {isConnected ? (
            <>
              <View className="min-h-11 flex-row items-center justify-between gap-3">
                <Text className={rowHead}>Connected</Text>
                <TouchableOpacity
                  onPress={handleDisconnect}
                  disabled={isDisconnecting}
                  hitSlop={8}
                  activeOpacity={PRESSED_OPACITY}
                  accessibilityRole="button"
                  accessibilityLabel="Disconnect Google Drive"
                  className="min-h-11 justify-center"
                >
                  <Text className="font-sans-semibold text-ink text-[14px] leading-5 underline">
                    {isDisconnecting ? "Disconnecting..." : "Disconnect"}
                  </Text>
                </TouchableOpacity>
              </View>
              <Text className={sub}>{settings?.google_account_email}</Text>
              <View className="mt-4 flex-row flex-wrap items-center gap-3">
                <SilverButton
                  label={isBackingUp ? "Backing up..." : "Backup now"}
                  onPress={handleBackupNow}
                  disabled={isBackingUp}
                />
                <SilverButton
                  label="Load backup"
                  variant="secondary"
                  onPress={() => setRestoreVisible(true)}
                />
              </View>
            </>
          ) : (
            <>
              <Text className={rowHead}>Not connected</Text>
              <Text className="mt-1 mb-4 font-sans text-ink-soft text-[14px] leading-5">
                Connect your own Google account to back up to a private, hidden folder in your
                Drive. Your backup never goes to a Finance App server.
              </Text>
              <SilverButton
                label={isConnecting ? "Connecting..." : "Connect Google Drive"}
                onPress={handleConnect}
                disabled={isConnecting}
              />
            </>
          )}
        </Plate>

        {/* Settings as headed rows on the ground, not another plate. */}
        <Text className={`${head} mb-3 mt-7`}>Settings</Text>
        <View
          style={{
            borderTopWidth: 1,
            borderBottomWidth: 1,
            borderTopColor: palette.hairlineSoft,
            borderBottomColor: palette.hairlineSoft,
          }}
        >
          <View className="flex-row items-center justify-between py-3.5" style={rule}>
            <View className="flex-1 pr-3">
              <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Automatic backup</Text>
              <Text className={sub}>Once a day, best effort, when connected</Text>
            </View>
            <Switch
              value={!!settings?.auto_backup_enabled}
              onValueChange={handleToggleAutoBackup}
              disabled={!isConnected}
              trackColor={switchTrack}
              thumbColor={palette.ink}
              accessibilityLabel="Automatic backup"
            />
          </View>

          <View className="flex-row items-center justify-between py-3.5" style={rule}>
            <View className="flex-1 pr-3">
              <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Encrypt backups</Text>
              <Text className={sub}>AES-256, key stays on this device</Text>
            </View>
            <Switch
              value={!!settings?.encryption_enabled}
              onValueChange={handleToggleEncryption}
              trackColor={switchTrack}
              thumbColor={palette.ink}
              accessibilityLabel="Encrypt backups"
            />
          </View>

          <TouchableOpacity
            onPress={() => setRecoveryVisible(true)}
            hitSlop={8}
            activeOpacity={PRESSED_OPACITY}
            accessibilityRole="button"
            accessibilityLabel="View or import recovery key"
            className="min-h-11 flex-row items-center justify-between py-3.5"
          >
            <Text className="font-sans-semibold text-[15px] leading-5 text-ink">View / import recovery key</Text>
            <Ionicons name="chevron-forward" size={18} color={palette.inkSoft} />
          </TouchableOpacity>
        </View>
            <Text className="mt-3 font-sans text-[12px] leading-4 text-ink-faint" maxFontSizeMultiplier={1.3}>
              Only the latest backup is kept; each new backup replaces the previous one.
            </Text>
          </>
        )}

        {showDriveBackup ? (
          <View className="mt-4" accessibilityRole="alert">
            <Text className="font-sans-semibold text-[13px] leading-[18px] text-ink">Your data is on the server</Text>
            <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
              Your data is on the server now. Backups here only cover what is stored on this phone, not the server&apos;s data.
            </Text>
          </View>
        ) : null}

        <ServerImportCard />

        {showServerBackup && (
          <>
            {/* Server backup: a user-initiated copy of the server's data, saved as a file. */}
            <Text className={`${head} mb-3 mt-7`}>Server backup</Text>
            <View
              style={{
                borderTopWidth: 1,
                borderBottomWidth: 1,
                borderTopColor: palette.hairlineSoft,
                borderBottomColor: palette.hairlineSoft,
              }}
            >
              <View className="py-3.5">
                <Text className={rowHead}>Download server backup</Text>
                <Text className={sub}>
                  Save a full copy of your server data — every table, including receipt and document files — as a JSON
                  file on this phone.
                </Text>
                <View className="mt-3.5 flex-row flex-wrap items-center gap-3">
                  <SilverButton
                    label={serverBackupBusy ? "Downloading..." : "Download server backup"}
                    onPress={handleDownloadServerBackup}
                    disabled={serverBackupBusy}
                  />
                </View>
                {serverBackupPath ? (
                  <Text className="mt-3 font-sans text-[13px] leading-[18px] text-ink-faint">Saved to {serverBackupPath}</Text>
                ) : null}
              </View>
            </View>
          </>
        )}
      </ScrollView>

      <RestoreModal visible={restoreVisible} onClose={() => setRestoreVisible(false)} />
      <RecoveryKeyModal visible={recoveryVisible} onClose={() => setRecoveryVisible(false)} />
    </ScreenFrame>
  );
}
