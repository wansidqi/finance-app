import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { HeroCard } from "@/components/silver/hero-card";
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
import { Ionicons } from "@expo/vector-icons";
import { dataSourceControlsVisible, isServerMode, onDataSourceChange } from "@/local/data-source";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  Animated as RNAnimated,
  Easing,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { ServerImportCard } from "./server-import-card";
import { RecoveryKeyModal } from "./recovery-key-modal";
import { RestoreModal } from "./restore-modal";

/** A continuously rotating icon — used wherever the UI needs to signal an in-progress async operation (backup upload, etc.) beyond just disabling the button. */
function SpinningIcon({ size, color }: { size: number; color: string }) {
  const rotation = useRef(new RNAnimated.Value(0)).current;

  useEffect(() => {
    const loop = RNAnimated.loop(
      RNAnimated.timing(rotation, {
        toValue: 1,
        duration: 900,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [rotation]);

  const spin = rotation.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });

  return (
    <RNAnimated.View style={{ transform: [{ rotate: spin }] }}>
      <Ionicons name="sync-outline" size={size} color={color} />
    </RNAnimated.View>
  );
}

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

  const [serverMode, setServerMode] = useState(isServerMode());
  useEffect(() => {
    setServerMode(isServerMode());
    return onDataSourceChange((m) => setServerMode(m === "server"));
  }, []);

  const switchTrack = { false: palette.trackOff, true: palette.verdigris };

  const rule = { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft };
  const head = "font-sans-semibold text-[17px] leading-6 text-ink-bright";
  const rowHead = "font-sans-semibold text-[15px] leading-5 text-ink";
  const sub = "mt-1 font-sans text-[14px] leading-5 text-ink-soft";

  return (
    <ScreenFrame
      title="Backup & restore"
      onBack={() => router.back()}
      dock={false}
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      >
        {/* Headline: when the data was last backed up. */}
        <HeroCard>
          <Text className="font-sans-medium text-[14px] leading-5 text-ink">Last backup</Text>
          <Animated.Text className="mt-1 font-sans-semibold text-[22px] leading-7" style={lastBackupStyle}>
            {settings?.last_backup_at ? formatDateTime(settings.last_backup_at) : "Never"}
          </Animated.Text>
          <Text className="mt-2 font-sans text-[14px] leading-5 text-ink">
            {isConnected ? "Stored in your own Google Drive." : "Connect Google Drive to back up your data."}
          </Text>
        </HeroCard>

        {/* Google Drive connection and backup actions */}
        <Text className={`${head} mb-3 mt-7`}>Google Drive</Text>
        <Plate>
          <Text className={rowHead}>{isConnected ? "Connected" : "Not connected"}</Text>
          {isConnected ? (
            <>
              <Text className={sub}>Connected as {settings?.google_account_email}</Text>
              <TouchableOpacity
                onPress={handleDisconnect}
                disabled={isDisconnecting}
                hitSlop={8}
                activeOpacity={PRESSED_OPACITY}
                accessibilityRole="button"
                accessibilityLabel="Disconnect Google Drive"
                className="self-start min-h-11 justify-center"
              >
                <Text className="font-sans-semibold text-ink text-[14px] leading-5 underline">
                  {isDisconnecting ? "Disconnecting..." : "Disconnect"}
                </Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text className="mt-1 mb-4 font-sans text-ink-soft text-[14px] leading-5">
                Connect your own Google account to back up your data to a private, hidden folder
                in your Drive.{" "}
                {dataSourceControlsVisible()
                  ? "Your backup never goes to a Finance App server; only the Data server section below sends data there, and only when you press its buttons."
                  : "Your data is never sent to any Finance App server."}
              </Text>
              <SilverButton
                label={isConnecting ? "Connecting..." : "Connect Google Drive"}
                onPress={handleConnect}
                disabled={isConnecting}
              />
            </>
          )}

          {settings?.last_backup_status === "FAILED" && (
            <Text className="mt-3 font-sans text-ember text-[14px] leading-5">
              Last attempt failed: {settings.last_backup_error}
            </Text>
          )}
          <View className="mt-4 flex-row flex-wrap items-center gap-3">
            {isBackingUp && <SpinningIcon size={16} color={palette.ink} />}
            <SilverButton
              label={isBackingUp ? "Backing up..." : "Backup now"}
              variant={isConnected ? "primary" : "secondary"}
              onPress={handleBackupNow}
              disabled={!isConnected || isBackingUp}
            />
            <SilverButton
              label="Load backup"
              variant="secondary"
              onPress={() => setRestoreVisible(true)}
              disabled={!isConnected}
            />
          </View>
        </Plate>

        {/* Schedule, encryption and recovery, grouped in one card. */}
        <Text className={`${head} mb-3 mt-7`}>Settings</Text>
        <Plate>
          <View className="flex-row items-center justify-between pb-3.5" style={rule}>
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
            className="min-h-11 flex-row items-center justify-between pt-3.5"
          >
            <Text className="font-sans-semibold text-[15px] leading-5 text-ink">View / import recovery key</Text>
            <Ionicons name="chevron-forward" size={18} color={palette.gold} />
          </TouchableOpacity>
        </Plate>
        <Text className="mt-3 font-sans text-[12px] leading-4 text-ink-faint" maxFontSizeMultiplier={1.3}>
          Only the latest backup is kept; each new backup replaces the previous one.
        </Text>

        {serverMode ? (
          <View className="mt-3 rounded-xl border border-hairline-soft px-3 py-2.5" accessibilityRole="alert">
            <Text className="font-sans-semibold text-[13px] leading-[18px] text-ink">Server mode is on</Text>
            <Text className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
              Your data is on the server now. Backups here only cover what is stored on this phone, not the server's data.
            </Text>
          </View>
        ) : null}

        <ServerImportCard />
      </ScrollView>

      <RestoreModal visible={restoreVisible} onClose={() => setRestoreVisible(false)} />
      <RecoveryKeyModal visible={recoveryVisible} onClose={() => setRecoveryVisible(false)} />
    </ScreenFrame>
  );
}
