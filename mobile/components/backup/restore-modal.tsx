import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { DriveBackupFile } from "@/interface/backup";
import { CAN_RESTORE_OTHER_ENVIRONMENTS } from "@/services/backup";
import { useAvailableBackups, useRestoreBackup } from "@/services/backup-hooks";
import { parseBackupFilename } from "@/services/backup-naming";
import { Ionicons } from "@expo/vector-icons";
import { DEFAULT_DOCK_SLOTS, getDestination, tabHref } from "@/constants/destinations";
import { getDockSlots } from "@/local/ui-settings-service";
import { dockSlotsAtom } from "@/state/dock.state";
import { useRouter } from "expo-router";
import { useSetAtom } from "jotai";
import { useState } from "react";
import { ActivityIndicator, Modal, ScrollView, Switch, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";

type Props = {
  visible: boolean;
  onClose: () => void;
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function RestoreModal({ visible, onClose }: Props) {
  // Dev builds only: also list preview/production backups from the shared Drive folder.
  const [includeOther, setIncludeOther] = useState(false);
  const { data = [], isLoading, refetch, isRefetching } = useAvailableBackups(visible, includeOther);
  const { mutateAsync: restore, isPending } = useRestoreBackup();
  const router = useRouter();
  const setDockSlots = useSetAtom(dockSlotsAtom);
  const { height } = useWindowDimensions();

  const [selected, setSelected] = useState<DriveBackupFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState("");

  const selectedInfo = selected ? parseBackupFilename(selected.filename) : null;
  // A preview/production backup restored into dev must be decrypted with that app's own key.
  const needsForeignKey =
    CAN_RESTORE_OTHER_ENVIRONMENTS && selectedInfo != null && !selectedInfo.isDev && selectedInfo.encrypted;

  const handleRestore = async () => {
    if (!selected) return;
    setError(null);
    try {
      await restore({
        driveFileId: selected.driveFileId,
        recoveryKeyHex: needsForeignKey ? recoveryKey : undefined,
      });
      haptic.success();
      setRestored(true);
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Restore failed");
    }
  };

  const handleDone = () => {
    setSelected(null);
    setRestored(false);
    setRecoveryKey("");
    onClose();
    // The restored database carries its own tab bar layout.
    getDockSlots()
      .catch((err) => {
        console.warn("Failed to reload tab bar layout", err);
        return DEFAULT_DOCK_SLOTS;
      })
      .then((slots) => {
        setDockSlots(slots);
        if (router.canDismiss()) router.dismissAll();
        router.navigate(tabHref(getDestination(slots[0])?.tab ?? "index"));
      });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
        <Sheet title="Restore backup" onClose={onClose}>
          {restored ? (
            <View className="px-0 py-8 items-center">
              <Ionicons name="checkmark-circle-outline" size={40} color={palette.verdigrisLt} />
              <Text className="font-sans-semibold text-ink-bright text-[17px] leading-6 mt-4 text-center">
                Restore complete
              </Text>
              <Text className="font-sans text-ink-soft text-[14px] leading-5 mt-1 text-center">
                Your data has been replaced with the selected backup.
              </Text>
              <View className="mt-6">
                <SilverButton label="Done" onPress={handleDone} />
              </View>
            </View>
          ) : selected ? (
            <View>
              <View className="mb-4">
                <Text className="font-sans-bold text-ember text-[17px] leading-6 mb-1">
                  Restore this backup?
                </Text>
                <Text className="font-sans-semibold text-ink text-[15px] leading-[22px] mb-2">
                  {formatDate(selected.createdAt)} · {formatSize(selected.sizeBytes)}
                  {selectedInfo && !selectedInfo.isDev && CAN_RESTORE_OTHER_ENVIRONMENTS ? " · preview/production" : ""}
                </Text>
                <Text className="font-sans text-ink-soft text-[14px] leading-5">
                  This replaces your current financial data with the selected backup. A safety
                  copy of your current data is created on-device first.
                </Text>
              </View>

              {needsForeignKey && (
                <View className="mb-4">
                  <Text className={labelClass}>Recovery key of the app that made this backup</Text>
                  <TextInput
                    value={recoveryKey}
                    onChangeText={setRecoveryKey}
                    placeholder="64-character recovery key"
                    placeholderTextColor={palette.inkFaint}
                    autoCapitalize="none"
                    autoCorrect={false}
                    className={`${fieldClass} text-[13px]`}
                    style={{ fontFamily: "monospace" }}
                  />
                  <Text className="font-sans text-ink-soft text-[12px] leading-4 mt-1">
                    Used for this restore only — it isn&apos;t saved, so this build&apos;s own key is unchanged.
                  </Text>
                </View>
              )}

              {error && (
                <Text className="font-sans text-ember text-[14px] leading-5 mb-3">{error}</Text>
              )}

              <View className="gap-3">
                <SilverButton
                  label={isPending ? "Restoring..." : "Restore"}
                  variant="danger"
                  onPress={handleRestore}
                  disabled={isPending || (needsForeignKey && recoveryKey.trim().length === 0)}
                  full
                />
                <SilverButton
                  label="Cancel"
                  variant="secondary"
                  onPress={() => setSelected(null)}
                  disabled={isPending}
                  full
                />
              </View>
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={{ paddingBottom: 8 }}
              style={{ maxHeight: height * 0.6 }}
              showsVerticalScrollIndicator={false}
            >
              {CAN_RESTORE_OTHER_ENVIRONMENTS && (
                <View className="flex-row items-center justify-between pb-3">
                  <Text className="font-sans text-ink-soft text-[13px] leading-4 flex-1 pr-3">
                    Dev only: include preview/production backups
                  </Text>
                  <Switch value={includeOther} onValueChange={setIncludeOther} />
                </View>
              )}
              {isLoading || isRefetching ? (
                <View className="py-10 items-center">
                  <ActivityIndicator color={palette.verdigrisLt} />
                </View>
              ) : data.length === 0 ? (
                <View className="py-10 items-center">
                  <Text className="font-sans text-ink-soft text-[14px] leading-5">
                    No backups found
                  </Text>
                  <View className="mt-4">
                    <SilverButton label="Refresh" variant="secondary" onPress={() => refetch()} />
                  </View>
                </View>
              ) : (
                <View>
                  {data.map((file) => (
                    <TouchableOpacity
                      key={file.driveFileId}
                      onPress={() => setSelected(file)}
                      accessibilityRole="button"
                      accessibilityLabel={`Restore backup from ${formatDate(file.createdAt)}, ${formatSize(file.sizeBytes)}`}
                      activeOpacity={PRESSED_OPACITY}
                      className="min-h-14 flex-row items-center justify-between py-[14px]"
                      style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
                    >
                      <View>
                        <Text className="font-sans-semibold text-ink text-[15px] leading-5">
                          {formatDate(file.createdAt)}
                        </Text>
                        <Text
                          className="font-sans text-ink-soft text-[12px] leading-4 mt-1"
                          style={{ fontVariant: ["tabular-nums"] }}
                        >
                          {formatSize(file.sizeBytes)}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={palette.gold} />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>
          )}
        </Sheet>
      </View>
    </Modal>
  );
}
