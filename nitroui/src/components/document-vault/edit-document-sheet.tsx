import { useEffect, useState } from "react";
import { ScrollView, ScrollViewContent, TextInput, View } from "nitro-ui-renderer";
import { launchCameraAsync, launchImageLibraryAsync } from "nitro-ui-image-picker";
import { haptic } from "../../constants/motion";
import type { VaultDocumentInterface } from "../../interface/document-vault";
import { getAllDocuments, updateVaultDocument } from "../../local/vault-service";
import { getDocumentAsync } from "../../platform/document-picker";
import { File } from "../../platform/file-system";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AppText } from "../silver/app-text";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { CaptureButtons, PickedFileRow, type PickedAsset } from "./capture-buttons";
import { ExpiryDateField, ExpiryToggleRow, todayIsoLocal } from "./expiry-field";
import { FolderChips } from "./folder-chips";

// Port of mobile/components/document-vault/edit-document-modal.tsx.
// Mobile structure kept exactly: non-fill Sheet, ScrollView capped at 66%
// of the window height, Save Changes inside the scroll, the file section
// (current file plate + optional replacement via the same capture row as
// Add). Unlike the previous nitro cut, replacement is now wired:
// updateVaultDocument receives the picked file's bytes when one is staged
// and leaves the stored file untouched otherwise. Save failures and
// picker failures surface through ErrorModal (mobile parity).

type Props = {
  visible: boolean;
  document: VaultDocumentInterface | null;
  onClose: () => void;
  onSaved: () => void;
};

export function EditDocumentSheet({ visible, document, onClose, onSaved }: Props) {
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [folder, setFolder] = useState("");
  const [hasExpiry, setHasExpiry] = useState(false);
  const [expiryDate, setExpiryDate] = useState("");
  const [replacementAsset, setReplacementAsset] = useState<PickedAsset | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [existingFolders, setExistingFolders] = useState<string[]>([]);
  // The renderer's TextInput is uncontrolled: seedKey/folderSeed remounts
  // push the seeded values in (same pattern as asset-sheet.tsx).
  const [seedKey, setSeedKey] = useState(0);
  const [folderSeed, setFolderSeed] = useState(0);

  useEffect(() => {
    if (!visible || !document) return;
    setName(document.name);
    setNote(document.note ?? "");
    setFolder(document.folder ?? "");
    setHasExpiry(!!document.expiry_date);
    setExpiryDate(document.expiry_date ? document.expiry_date.slice(0, 10) : "");
    setReplacementAsset(null);
    setSeedKey((k) => k + 1);
    setFolderSeed((k) => k + 1);
  }, [visible, document]);

  // Distinct folders already in the vault, for the suggestion chips.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    void (async () => {
      try {
        const docs = await getAllDocuments();
        if (cancelled) return;
        const names = docs.map((d) => d.folder?.trim()).filter((f): f is string => !!f);
        setExistingFolders(Array.from(new Set(names)).sort());
      } catch {
        if (!cancelled) setExistingFolders([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visible]);

  const isComplete = name.trim().length > 0;

  const showFailure = (err: unknown, fallback: string) => {
    haptic.error();
    showError({ message: err instanceof Error ? err.message : fallback });
  };

  const handleSave = async () => {
    if (!document || isSaving) return;
    setIsSaving(true);
    try {
      const file = replacementAsset
        ? {
            file_name: replacementAsset.fileName,
            mime_type: replacementAsset.mimeType,
            bytes: await new File(replacementAsset.uri).bytes(),
          }
        : null;
      await updateVaultDocument(document.id, {
        name: name.trim(),
        expiry_date: hasExpiry && expiryDate ? expiryDate : null,
        note: note.trim() || null,
        folder: folder.trim() || null,
        file,
      });
      haptic.success();
      onSaved();
      onClose();
    } catch (err) {
      showFailure(err, "Failed to save document");
    } finally {
      setIsSaving(false);
    }
  };

  const handleTakePhoto = async () => {
    try {
      const result = await launchCameraAsync({ quality: 0.7 });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setReplacementAsset({
        uri: asset.uri,
        fileName: asset.fileName ?? `document-${Date.now()}.jpg`,
        mimeType: asset.mimeType ?? "image/jpeg",
      });
    } catch (err) {
      showFailure(err, "Couldn't take a photo");
    }
  };

  const handleChoosePhoto = async () => {
    try {
      const result = await launchImageLibraryAsync({ quality: 0.7 });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setReplacementAsset({
        uri: asset.uri,
        fileName: asset.fileName ?? `document-${Date.now()}.jpg`,
        mimeType: asset.mimeType ?? "image/jpeg",
      });
    } catch (err) {
      showFailure(err, "Couldn't choose a photo");
    }
  };

  const handleChooseDocument = async () => {
    try {
      const result = await getDocumentAsync({ type: "*/*" });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setReplacementAsset({
        uri: asset.uri,
        fileName: asset.name,
        mimeType: asset.mimeType ?? "application/octet-stream",
      });
    } catch (err) {
      showFailure(err, "Couldn't choose a file");
    }
  };

  const handleToggleExpiry = () => {
    haptic.select();
    setHasExpiry((prev) => {
      if (!prev && !expiryDate) setExpiryDate(todayIsoLocal());
      return !prev;
    });
  };

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title="Edit Document"
          subtitle="Update the name, folder, note, or expiry"
          onClose={onClose}
        >
          <ScrollView showsVerticalScrollIndicator={false} layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 4 }}>
              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Name</AppText>
                <FieldInput
                  seedKey={`name-${seedKey}`}
                  defaultValue={name}
                  placeholder='e.g., "MyKad", "Takaful Policy #4821"'
                  disabled={isSaving}
                  onText={setName}
                />
              </View>

              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Folder (optional)</AppText>
                <FieldInput
                  seedKey={`folder-${seedKey}-${folderSeed}`}
                  defaultValue={folder}
                  placeholder='e.g., "IC", "Project A"'
                  disabled={isSaving}
                  onText={setFolder}
                />
                <FolderChips
                  folders={existingFolders}
                  selected={folder}
                  disabled={isSaving}
                  onSelect={(f) => {
                    setFolder(f);
                    setFolderSeed((k) => k + 1);
                  }}
                />
              </View>

              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Note (optional)</AppText>
                <FieldInput
                  seedKey={`note-${seedKey}`}
                  defaultValue={note}
                  placeholder="Any extra detail"
                  disabled={isSaving}
                  onText={setNote}
                />
              </View>

              <View layout={{ marginBottom: 24 }}>
                <ExpiryToggleRow hasExpiry={hasExpiry} onToggle={handleToggleExpiry} disabled={isSaving} />
                {hasExpiry ? (
                  <ExpiryDateField value={expiryDate} onChange={setExpiryDate} disabled={isSaving} />
                ) : null}
              </View>

              <View layout={{ marginBottom: 24 }}>
                <AppText {...fieldLabelText()}>File</AppText>
                {replacementAsset ? (
                  <PickedFileRow
                    fileName={replacementAsset.fileName}
                    mimeType={replacementAsset.mimeType}
                    onRemove={() => setReplacementAsset(null)}
                  />
                ) : (
                  <>
                    <PickedFileRow
                      fileName={document?.file_name ?? ""}
                      mimeType={document?.mime_type ?? "application/octet-stream"}
                      marginBottom={12}
                    />
                    <AppText {...fieldLabelText()}>Replace file (optional)</AppText>
                    <CaptureButtons
                      disabled={isSaving}
                      onCamera={() => void handleTakePhoto()}
                      onPhoto={() => void handleChoosePhoto()}
                      onFile={() => void handleChooseDocument()}
                    />
                  </>
                )}
              </View>

              <SilverButton
                label={isSaving ? "Saving" : "Save Changes"}
                variant="primary"
                full
                loading={isSaving}
                disabled={!isComplete || isSaving}
                accessibilityLabel="Save Changes"
                onPress={() => void handleSave()}
              />
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  );
}

// Mobile's FieldInput (shared field box around the native input). The
// focused gold border needs a focus callback the renderer TextInput does
// not expose in JSX props, so the box keeps its resting style.
function FieldInput({
  seedKey,
  defaultValue,
  placeholder,
  disabled,
  onText,
}: {
  seedKey: string;
  defaultValue: string;
  placeholder: string;
  disabled: boolean;
  onText: (text: string) => void;
}) {
  return (
    <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
      <TextInput
        key={seedKey}
        defaultValue={defaultValue}
        placeholder={placeholder}
        isUserInteractionEnabled={!disabled}
        layout={{ flex: 1 }}
        onTextChanged={(change) => onText(change.text)}
      />
    </View>
  );
}
