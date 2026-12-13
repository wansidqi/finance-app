import { useEffect, useRef, useState } from "react";
import { ScrollView, ScrollViewContent, Text, TextInput, View } from "nitro-ui-renderer";
import { Clipboard } from "nitro-ui-clipboard";
import { palette } from "../../constants/palette";
import { haptic } from "../../constants/motion";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import {
  getEncryptionRecoveryKey,
  getOrCreateEncryptionKey,
  importEncryptionRecoveryKey,
} from "../../services/backup-encryption";

export type RecoveryKeySheetMode = "view" | "import";

type Props = {
  visible: boolean;
  initialMode: RecoveryKeySheetMode;
  onClose: () => void;
  onImported?: () => void;
};

const RECOVERY_KEY_PATTERN = /^[0-9a-f]{64}$/;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function errMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/**
 * View / import this device's backup encryption (recovery) key — parity with
 * mobile's RecoveryKeyModal. The key is only fetched/copied after the user
 * explicitly opens this sheet (guarded behind the "View recovery key" /
 * "Import recovery key" taps on BackupScreen); nothing secret is rendered
 * by default. Port notes: RN Modal/KeyboardAvoidingView become SheetHost;
 * expo-clipboard becomes nitro-ui-clipboard's synchronous setString; the
 * renderer's Text has no `selectable` prop used elsewhere, so the key is
 * plain wrapping text with an explicit Copy button.
 */
export function RecoveryKeySheet({ visible, initialMode, onClose, onImported }: Props) {
  const [mode, setMode] = useState<RecoveryKeySheetMode>(initialMode);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [keyLoading, setKeyLoading] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [importValue, setImportValue] = useState("");
  const [importSession, setImportSession] = useState(0);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
  }, []);

  // Seed the section from the tap that opened the sheet, each time it opens.
  useEffect(() => {
    if (visible) {
      setMode(initialMode);
      setImportError(null);
      setImportSuccess(false);
      setCopied(false);
    }
  }, [visible, initialMode]);

  useEffect(() => {
    if (!visible || mode !== "view") return;
    let cancelled = false;
    setKeyLoading(true);
    setKeyError(null);
    void (async () => {
      try {
        const existing = await getEncryptionRecoveryKey();
        const key = existing ?? bytesToHex(await getOrCreateEncryptionKey());
        if (!cancelled) setCurrentKey(key);
      } catch (err) {
        if (!cancelled) setKeyError(errMessage(err, "Couldn't load the recovery key"));
      } finally {
        if (!cancelled) setKeyLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible, mode]);

  const handleCopy = () => {
    if (!currentKey) return;
    try {
      Clipboard.setString(currentKey);
      haptic.select();
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      setKeyError(errMessage(err, "Couldn't copy the recovery key"));
    }
  };

  const handleImport = async () => {
    const normalized = importValue.trim().toLowerCase();
    setImportError(null);
    setImportSuccess(false);
    if (!RECOVERY_KEY_PATTERN.test(normalized)) {
      haptic.error();
      setImportError("Recovery key must be a 64-character hex string");
      return;
    }
    setImportBusy(true);
    try {
      await importEncryptionRecoveryKey(normalized);
      haptic.success();
      setCurrentKey(normalized);
      setImportValue("");
      setImportSession((s) => s + 1);
      setImportSuccess(true);
      onImported?.();
    } catch (err) {
      haptic.error();
      setImportError(errMessage(err, "Invalid recovery key"));
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <Sheet title="Recovery key" onClose={onClose}>
        <ScrollView layout={{ maxHeight: 480 }}>
          <ScrollViewContent>
            <Text color={palette.ember} fontSize={17} lineHeight={24} fontWeight="semibold" layout={{ marginBottom: 4 }} numberOfLines={1}>
              Save this key somewhere safe.
            </Text>
            <Text color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 16 }} numberOfLines={4}>
              It encrypts your backups on this device and is never uploaded anywhere. Without it, an encrypted
              backup can&apos;t be restored on a new device or after reinstalling.
            </Text>

            <View layout={{ flexDirection: "row", gap: 12, marginBottom: 16 }}>
              <View layout={{ flex: 1 }}>
                <SilverButton
                  label="View key"
                  variant={mode === "view" ? "primary" : "secondary"}
                  onPress={() => setMode("view")}
                  full
                />
              </View>
              <View layout={{ flex: 1 }}>
                <SilverButton
                  label="Import key"
                  variant={mode === "import" ? "primary" : "secondary"}
                  onPress={() => setMode("import")}
                  full
                />
              </View>
            </View>

            {mode === "view" ? (
              <View>
                <Text {...fieldLabelText()}>This device&apos;s key</Text>
                <View layout={{ ...fieldBoxLayout(), paddingVertical: 12 }} style={fieldBoxStyle()}>
                  <Text color={palette.ink} fontSize={13} lineHeight={20} numberOfLines={6}>
                    {keyLoading ? "Loading…" : (keyError ?? currentKey ?? "No encryption key yet — enable encryption first.")}
                  </Text>
                </View>
                {currentKey && !keyError ? (
                  <View layout={{ marginTop: 8, marginBottom: 4 }}>
                    <SilverButton
                      label={copied ? "Copied" : "Copy to clipboard"}
                      variant="text"
                      onPress={handleCopy}
                    />
                  </View>
                ) : null}
                <Text {...hintText()}>
                  Anyone with this key can decrypt your backups. Store it somewhere safe, separate from this phone.
                </Text>
              </View>
            ) : (
              <View>
                <Text {...fieldLabelText()}>Restore a key (new device / reinstall)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`import-${importSession}`}
                    placeholder="64-character recovery key"
                    layout={{ flex: 1 }}
                    isUserInteractionEnabled={!importBusy}
                    onTextChanged={(change) => setImportValue(change.text)}
                  />
                </View>
                {importError ? (
                  <Text color={palette.ember} fontSize={14} lineHeight={20} layout={{ marginTop: 8 }} numberOfLines={3}>
                    {importError}
                  </Text>
                ) : null}
                {importSuccess ? (
                  <Text color={palette.verdigrisLt} fontSize={14} lineHeight={20} layout={{ marginTop: 8 }} numberOfLines={1}>
                    Recovery key imported.
                  </Text>
                ) : null}
                <View layout={{ marginTop: 16 }}>
                  <SilverButton
                    label={importBusy ? "Importing…" : "Import key"}
                    onPress={() => void handleImport()}
                    disabled={importBusy || !importValue.trim()}
                    loading={importBusy}
                    full
                  />
                </View>
                <Text {...hintText()}>
                  Importing replaces this device&apos;s key, so backups made with the old key on this device will no
                  longer decrypt here.
                </Text>
              </View>
            )}
          </ScrollViewContent>
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}
