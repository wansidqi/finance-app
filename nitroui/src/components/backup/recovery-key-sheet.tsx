import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, ScrollViewContent, TapGestureRecognizer, TextInput, View } from "nitro-ui-renderer";
import { Clipboard } from "nitro-ui-clipboard";
import { palette } from "../../constants/palette";
import { haptic } from "../../constants/motion";
import {
  getEncryptionRecoveryKey,
  importEncryptionRecoveryKey,
} from "../../services/backup-encryption";
import { AppText } from "../silver/app-text";
import { errorText, fieldBoxLayout, fieldBoxStyle, fieldLabelText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";

// Port of mobile/components/backup/recovery-key-modal.tsx: non-fill Sheet,
// ScrollView capped at 62% of the window height, view-key section and
// import section stacked in one scroll (hairline divider between), key in
// a monospace-intent field box with a text Copy action. Prop signature is
// preserved from the previous nitro cut (`initialMode` from BackupScreen's
// View/Import entry points); mobile shows both sections at once, so the
// mode no longer switches anything and is accepted-and-ignored. Mobile's
// view section never creates a key (shows "No encryption key yet — enable
// encryption first."), so neither does this port. Import errors render
// inline (mobile parity); the local 64-hex check mirrors the service's.

export type RecoveryKeySheetMode = "view" | "import";

type Props = {
  visible: boolean;
  initialMode: RecoveryKeySheetMode;
  onClose: () => void;
  onImported?: () => void;
};

const RECOVERY_KEY_PATTERN = /^[0-9a-f]{64}$/;

function errMessage(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

export function RecoveryKeySheet({ visible, initialMode, onClose, onImported }: Props) {
  void initialMode;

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

  useEffect(() => {
    if (!visible) return;
    setImportError(null);
    setImportSuccess(false);
    setCopied(false);
    let cancelled = false;
    setKeyLoading(true);
    setKeyError(null);
    void (async () => {
      try {
        const key = await getEncryptionRecoveryKey();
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
  }, [visible]);

  const copyLatest = useRef({ currentKey });
  copyLatest.current = { currentKey };
  const copyTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      const key = copyLatest.current.currentKey;
      if (!key) return;
      try {
        Clipboard.setString(key);
        haptic.select();
        setCopied(true);
        if (copyTimer.current) clearTimeout(copyTimer.current);
        copyTimer.current = setTimeout(() => setCopied(false), 2000);
      } catch (err) {
        setKeyError(errMessage(err, "Couldn't copy the recovery key"));
      }
    };
    return recognizer;
  }, []);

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

  const canImport = !!importValue.trim() && !importBusy;

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <Sheet fill title="Recovery key" onClose={onClose}>
        <ScrollView showsVerticalScrollIndicator={false} layout={{ flex: 1 }}>
          <ScrollViewContent>
            <AppText color={palette.ember} fontWeight="bold" fontSize={17} lineHeight={24} layout={{ marginBottom: 4 }} numberOfLines={2}>
              Save this key somewhere safe.
            </AppText>
            <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 16 }} numberOfLines={4}>
              It encrypts your backups on this device and is never uploaded anywhere. Without it, an encrypted
              backup can&apos;t be restored on a new device or after reinstalling.
            </AppText>

            <AppText {...fieldLabelText()}>This device&apos;s key</AppText>
            <View layout={{ ...fieldBoxLayout(), paddingVertical: 12 }} style={fieldBoxStyle()}>
              <AppText color={palette.ink} fontSize={13} lineHeight={20} numberOfLines={6}>
                {keyLoading ? "Loading…" : (currentKey ?? "No encryption key yet — enable encryption first.")}
              </AppText>
            </View>
            {keyError ? <AppText {...errorText()} numberOfLines={2}>{keyError}</AppText> : null}
            {currentKey && !keyError ? (
              <View
                layout={{ alignSelf: "flex-start", minHeight: 44, justifyContent: "center", marginBottom: 8 }}
                gestureRecognizers={[copyTap]}
              >
                <AppText color={palette.verdigrisLt} fontWeight="semibold" fontSize={14} lineHeight={20} numberOfLines={1}>
                  {copied ? "Copied" : "Copy to clipboard"}
                </AppText>
              </View>
            ) : null}

            <View layout={{ marginVertical: 20, height: 1, width: "100%" }} style={{ background: palette.hairlineSoft }} />

            <AppText {...fieldLabelText()}>Restore a key (new device / reinstall)</AppText>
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
              <AppText {...errorText()} numberOfLines={3}>
                {importError}
              </AppText>
            ) : null}
            {importSuccess ? (
              <AppText color={palette.verdigrisLt} fontSize={14} lineHeight={20} layout={{ marginTop: 8 }} numberOfLines={2}>
                Recovery key imported.
              </AppText>
            ) : null}
            <View layout={{ marginTop: 16 }}>
              <SilverButton
                label={importBusy ? "Importing" : "Import key"}
                onPress={() => void handleImport()}
                disabled={!canImport}
                loading={importBusy}
                full
              />
            </View>
          </ScrollViewContent>
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}
