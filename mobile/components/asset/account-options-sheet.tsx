import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { AssetInterface } from "@/interface/asset";
import { useUpdateAsset } from "@/services/asset";
import { useEffect, useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

type Props = {
  visible: boolean;
  onClose: () => void;
  asset: AssetInterface;
  /** Asks the page to confirm and delete the account. */
  onDelete: () => void;
};

/** One popup for the account's own settings: rename, note, and delete. */
export function AccountOptionsSheet({ visible, onClose, asset, onDelete }: Props) {
  const { mutateAsync: updateAsset } = useUpdateAsset();
  const { error, isVisible, hideError, showError } = useErrorModal();
  const [name, setName] = useState(asset.name);
  const [note, setNote] = useState(asset.note ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(asset.name);
    setNote(asset.note ?? "");
    setSaving(false);
    // Seed only when the popup opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const changed = name.trim() !== asset.name || note.trim() !== (asset.note ?? "");
  const disabled = saving || name.trim() === "" || !changed;

  const save = async () => {
    try {
      setSaving(true);
      await updateAsset({ id: asset.id, name: name.trim(), note: note.trim() || null });
      haptic.success();
      onClose();
    } catch (e: any) {
      haptic.error();
      showError(e?.response?.data ?? { message: e?.message ?? "Could not save" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        title="Account options"
        subtitle={asset.name}
        onClose={onClose}
        footer={<SilverButton label={saving ? "Saving..." : "Save"} variant="primary" full disabled={disabled} onPress={save} />}
      >
        <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <View className="mb-4">
            <Text className={labelClass}>Name</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="Account name"
              placeholderTextColor={palette.inkFaint}
              selectionColor={palette.verdigrisLt}
              className={fieldClass}
            />
          </View>
          <View className="mb-5">
            <Text className={labelClass}>Note (optional)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="e.g., Emergency fund"
              placeholderTextColor={palette.inkFaint}
              selectionColor={palette.verdigrisLt}
              multiline
              numberOfLines={2}
              className={fieldClass}
              style={{ minHeight: 56, textAlignVertical: "top" }}
            />
          </View>
          <View className="mb-2 pt-4" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
            <SilverButton label="Delete account" variant="danger" full onPress={onDelete} />
          </View>
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}
