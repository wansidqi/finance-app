import { useEffect, useState } from "react";
import { ScrollView, ScrollViewContent, Text, TextInput, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import type { VaultDocumentInterface } from "../../interface/document-vault";
import { updateVaultDocument } from "../../local/vault-service";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { DateField } from "../silver/date-field";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { palette } from "../../constants/palette";

// Port of mobile/components/document-vault/edit-document-modal.tsx, scoped to
// metadata: name, folder, note, expiry. Gaps vs mobile:
// - No file replacement (mobile's camera/photo/file pickers) — the stored
//   file is left untouched; updateVaultDocument is called without `file`.
// - No existing-folder suggestions (mobile chips) — TODO: chips from the
//   distinct folders already in the vault.
// - Expiry uses the native DateField picker (Modules/DatePicker); mobile's
//   on/off switch is not replicated — empty value means no expiry (null).

type Props = {
  visible: boolean;
  document: VaultDocumentInterface | null;
  onClose: () => void;
  onSaved: () => void;
};

/** Strict YYYY-MM-DD calendar check (rejects e.g. 2026-02-31). */
function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function EditDocumentSheet({ visible, document, onClose, onSaved }: Props) {
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [name, setName] = useState("");
  const [folder, setFolder] = useState("");
  const [note, setNote] = useState("");
  const [expiry, setExpiry] = useState("");
  // Re-seed every open. The renderer's TextInput is uncontrolled, so the
  // seedKey remount pushes the seeded defaultValue into the fields (same
  // approach as asset-sheet.tsx).
  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(document?.name ?? "");
    setFolder(document?.folder ?? "");
    setNote(document?.note ?? "");
    setExpiry(document?.expiry_date ? document.expiry_date.slice(0, 10) : "");
    setAttempted(false);
    setSeedKey((k) => k + 1);
  }, [visible, document]);

  const nameError = name.trim() ? null : "Name is required";
  const expiryText = expiry.trim();
  const expiryError =
    expiryText && !isValidIsoDate(expiryText) ? "Enter a valid date as YYYY-MM-DD" : null;

  const handleSave = async () => {
    if (!document || busy) return;
    setAttempted(true);
    if (nameError || expiryError) return;
    setBusy(true);
    try {
      await updateVaultDocument(document.id, {
        name: name.trim(),
        expiry_date: expiryText || null,
        note: note.trim() || null,
        folder: folder.trim() || null,
      });
      haptic.success();
      onSaved();
      onClose();
    } catch (err) {
      haptic.error();
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title="Edit document"
          subtitle="Update the name, folder, note, or expiry"
          onClose={onClose}
          footer={
            <SilverButton
              label={busy ? "Saving…" : "Save changes"}
              variant="primary"
              full
              loading={busy}
              disabled={busy}
              accessibilityLabel="Save changes"
              onPress={() => void handleSave()}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Name</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`name-${seedKey}`}
                    defaultValue={name}
                    placeholder='e.g., "MyKad", "Takaful Policy #4821"'
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setName(change.text)}
                  />
                </View>
                {attempted && nameError ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {nameError}
                  </Text>
                ) : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Folder (optional)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`folder-${seedKey}`}
                    defaultValue={folder}
                    placeholder='e.g., "IC", "Project A"'
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setFolder(change.text)}
                  />
                </View>
                {/* TODO: existing-folder suggestion chips (mobile parity). */}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Note (optional)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`note-${seedKey}`}
                    defaultValue={note}
                    placeholder="Any extra detail"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setNote(change.text)}
                  />
                </View>
              </View>

              <View layout={{ marginBottom: 16 }}>
                <DateField
                  label="Expiry date (optional)"
                  value={expiry}
                  onChange={setExpiry}
                  placeholder="No expiry"
                  hint="Leave empty for no expiry."
                  disabled={busy}
                />
                {attempted && expiryError ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {expiryError}
                  </Text>
                ) : null}
              </View>
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  );
}
