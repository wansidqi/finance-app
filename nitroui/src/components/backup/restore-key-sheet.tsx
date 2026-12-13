import { useEffect, useState } from "react";
import { TextInput, View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { haptic } from "../../constants/motion";
import { AppText } from "../silver/app-text";
import { errorText, fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";

// Pre-confirm step for encrypted backups, geometry-matched to the selected
// state of mobile's restore-modal.tsx: ember bold "Restore this backup?"
// title, semibold meta line, soft body copy, labelled key field, then
// Continue/Cancel stacked with gap 12 in the non-fill sheet. Nitro flow
// differs from mobile's modal (which restores directly and only asks for a
// key on cross-environment backups): here the key is OPTIONAL — blank uses
// this device's stored key; a typed key is imported as this device's key by
// the caller before the destructive confirm (BackupScreen). `backupFilename`
// stays in the props for signature compatibility with BackupScreen but is
// not rendered — mobile's confirm shows only date · size (the filename is
// on the screen's backup row and in its confirm description).

type Props = {
  visible: boolean;
  backupFilename: string;
  backupMeta: string;
  onClose: () => void;
  /** Continue to the destructive confirm; `keyHex` is set only when the user typed one. */
  onContinue: (recoveryKeyHex?: string) => void;
};

const RECOVERY_KEY_PATTERN = /^[0-9a-f]{64}$/;

export function RestoreKeySheet({ visible, backupFilename, backupMeta, onClose, onContinue }: Props) {
  void backupFilename;
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState(0);

  // Fresh empty field every open (the uncontrolled TextInput remounts).
  useEffect(() => {
    if (!visible) return;
    setValue("");
    setError(null);
    setSession((s) => s + 1);
  }, [visible]);

  const handleContinue = () => {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) {
      onContinue(undefined);
      return;
    }
    if (!RECOVERY_KEY_PATTERN.test(trimmed)) {
      haptic.error();
      setError("Recovery key must be a 64-character hex string");
      return;
    }
    onContinue(trimmed);
  };

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <Sheet title="Restore backup" onClose={onClose}>
        <View layout={{ marginBottom: 16 }}>
          <AppText color={palette.ember} fontWeight="bold" fontSize={17} lineHeight={24} layout={{ marginBottom: 4 }} numberOfLines={2}>
            Restore this backup?
          </AppText>
          <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={22} layout={{ marginBottom: 8 }} numberOfLines={3}>
            {backupMeta}
          </AppText>
          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} numberOfLines={4}>
            This backup is encrypted with a recovery key. Leave the field blank to use this device&apos;s stored
            key, or enter the key from the device that made this backup.
          </AppText>
        </View>

        <AppText {...fieldLabelText()}>Recovery key (optional)</AppText>
        <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
          <TextInput
            key={`restore-key-${session}`}
            placeholder="64-character recovery key"
            layout={{ flex: 1 }}
            onTextChanged={(change) => {
              setValue(change.text);
              setError(null);
            }}
          />
        </View>
        {error ? (
          <AppText {...errorText()} numberOfLines={2}>
            {error}
          </AppText>
        ) : null}
        <AppText {...hintText()} numberOfLines={3}>
          If you enter a key, it is saved as this device&apos;s recovery key so the backup can decrypt.
        </AppText>

        <View layout={{ marginTop: 16, gap: 12 }}>
          <SilverButton label="Continue" onPress={handleContinue} full />
          <SilverButton label="Cancel" variant="secondary" onPress={onClose} full />
        </View>
      </Sheet>
    </SheetHost>
  );
}
