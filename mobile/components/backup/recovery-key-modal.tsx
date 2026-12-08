import { boxClass, fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useEncryptionRecoveryKey, useImportRecoveryKey } from "@/services/backup-hooks";
import * as Clipboard from "expo-clipboard";
import { useEffect, useRef, useState } from "react";
import { Modal, ScrollView, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * Lets the user view their device's current backup encryption key (to save
 * somewhere safe) or paste in a previously-saved one — needed to restore an
 * encrypted backup on a new device or after reinstalling, since the key is
 * never sent anywhere on its own. See plan.md's "Backup Encryption" section.
 */
export function RecoveryKeyModal({ visible, onClose }: Props) {
  const { data: currentKey } = useEncryptionRecoveryKey();
  const { mutateAsync: importKey, isPending } = useImportRecoveryKey();
  const [importValue, setImportValue] = useState("");
  const [copied, setCopied] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);

  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const handleCopy = async () => {
    if (!currentKey) return;
    await Clipboard.setStringAsync(currentKey);
    haptic.select();
    setCopied(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(false), 2000);
  };

  const handleImport = async () => {
    setImportError(null);
    setImportSuccess(false);
    try {
      await importKey(importValue);
      haptic.success();
      setImportValue("");
      setImportSuccess(true);
    } catch (err: any) {
      haptic.error();
      setImportError(err?.message ?? "Invalid recovery key");
    }
  };

  const canImport = !!importValue.trim() && !isPending;
  const { height } = useWindowDimensions();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
          <Sheet title="Recovery key" onClose={onClose}>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
              style={{ maxHeight: height * 0.62 }}
            >
              <Text className="font-sans-bold text-ember text-[17px] leading-6 mb-1">
                Save this key somewhere safe.
              </Text>
              <Text className="font-sans text-ink-soft text-[14px] leading-5 mb-4">
                It encrypts your backups on this device and is never uploaded anywhere. Without
                it, an encrypted backup can&apos;t be restored on a new device or after
                reinstalling.
              </Text>

              <Text className={labelClass}>This device&apos;s key</Text>
              <View className={`${boxClass} py-3`}>
                <Text selectable className="flex-1 text-ink text-[13px] leading-5" style={{ fontFamily: "monospace" }}>
                  {currentKey ?? "No encryption key yet — enable encryption first."}
                </Text>
              </View>
              {currentKey && (
                <TouchableOpacity
                  onPress={handleCopy}
                  accessibilityRole="button"
                  accessibilityLabel="Copy recovery key to clipboard"
                  hitSlop={8}
                  activeOpacity={PRESSED_OPACITY}
                  className="self-start min-h-11 justify-center mb-2"
                >
                  <Text className="font-sans-semibold text-verdigris-lt text-[14px] leading-5">
                    {copied ? "Copied" : "Copy to clipboard"}
                  </Text>
                </TouchableOpacity>
              )}

              <View className="my-5 h-px" style={{ backgroundColor: palette.hairlineSoft }} />

              <Text className={labelClass}>Restore a key (new device / reinstall)</Text>
              <TextInput
                value={importValue}
                onChangeText={setImportValue}
                placeholder="64-character recovery key"
                placeholderTextColor={palette.inkFaint}
                autoCapitalize="none"
                autoCorrect={false}
                className={`${fieldClass} text-[13px]`}
                style={{ fontFamily: "monospace" }}
              />
              {importError && (
                <Text className="font-sans text-ember text-[14px] leading-5 mt-2">{importError}</Text>
              )}
              {importSuccess && (
                <Text className="font-sans text-verdigris-lt text-[14px] leading-5 mt-2">
                  Recovery key imported.
                </Text>
              )}
              <View className="mt-4">
                <SilverButton
                  label={isPending ? "Importing..." : "Import key"}
                  onPress={handleImport}
                  disabled={!canImport}
                  full
                />
              </View>
            </ScrollView>
          </Sheet>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
