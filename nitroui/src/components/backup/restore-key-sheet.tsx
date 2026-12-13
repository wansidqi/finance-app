import { useState } from "react";
import { Text, TextInput, View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { haptic } from "../../constants/motion";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";

type Props = {
  visible: boolean;
  backupFilename: string;
  backupMeta: string;
  onClose: () => void;
  /** Continue to the destructive confirm; `keyHex` is set only when the user typed one. */
  onContinue: (recoveryKeyHex?: string) => void;
};

const RECOVERY_KEY_PATTERN = /^[0-9a-f]{64}$/;

/**
 * Pre-confirm step for encrypted backups (parity with mobile RestoreModal's
 * recovery-key field, adapted): the service decrypts same-environment
 * backups with this device's stored key, so the key is OPTIONAL here — blank
 * uses the stored key. Enter one only when the stored key fails (new device
 * / reinstall); the caller then imports it as this device's key before
 * restoring. Mount with a `key` that changes per backup so the uncontrolled
 * TextInput starts empty.
 */
export function RestoreKeySheet({ visible, backupFilename, backupMeta, onClose, onContinue }: Props) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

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
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" layout={{ marginBottom: 4 }} numberOfLines={2} ellipsizeMode="tail">
            {backupFilename}
          </Text>
          <Text color={palette.inkSoft} fontSize={14} lineHeight={20} numberOfLines={3}>
            {`${backupMeta} · Encrypted`}
          </Text>
          <Text color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 8 }} numberOfLines={4}>
            This backup is encrypted with a recovery key. Leave the field blank to use this device&apos;s stored
            key, or enter the key from the device that made this backup.
          </Text>
        </View>

        <Text {...fieldLabelText()}>Recovery key (optional)</Text>
        <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
          <TextInput
            placeholder="64-character recovery key"
            layout={{ flex: 1 }}
            onTextChanged={(change) => {
              setValue(change.text);
              setError(null);
            }}
          />
        </View>
        {error ? (
          <Text color={palette.ember} fontSize={14} lineHeight={20} layout={{ marginTop: 8 }} numberOfLines={2}>
            {error}
          </Text>
        ) : null}

        <View layout={{ marginTop: 16, gap: 12 }}>
          <SilverButton label="Continue" onPress={handleContinue} full />
          <SilverButton label="Cancel" variant="secondary" onPress={onClose} full />
        </View>
        <Text {...hintText()}>
          If you enter a key, it is saved as this device&apos;s recovery key so the backup can decrypt.
        </Text>
      </Sheet>
    </SheetHost>
  );
}
