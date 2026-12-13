import { useEffect, useState } from "react";
import { ScrollView, ScrollViewContent, TextInput, View } from "nitro-ui-renderer";
import { launchCameraAsync, launchImageLibraryAsync } from "nitro-ui-image-picker";
import { Share } from "nitro-ui-share";
import { haptic } from "../../constants/motion";
import { addVaultDocument, getAllDocuments } from "../../local/vault-service";
import { getDocumentAsync } from "../../platform/document-picker";
import { File } from "../../platform/file-system";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AppText } from "../silver/app-text";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText } from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { CaptureButtons, PickedFileRow, VaultOutlineButton, type PickedAsset } from "./capture-buttons";
import { DocumentPreviewModal } from "./document-preview-modal";
import { ExpiryDateField, ExpiryToggleRow, todayIsoLocal } from "./expiry-field";
import { FolderChips } from "./folder-chips";

// Port of mobile/components/document-vault/add-document-modal.tsx. Mobile
// structure kept exactly: non-fill Sheet, ScrollView capped at 66% of the
// window height, Save Document inside the scroll (not a pinned footer).
// One document record = one file (mobile parity), picked file only staged
// until Save. Port notes: camera/photo via nitro-ui-image-picker (quality
// 0.7, single-select), file via platform document-picker; permission-denied
// and share failures surface through ErrorModal (mobile used Alert.alert);
// Download shares the staged file URI via nitro-ui-share (iOS shares the
// file, Android shares its URL as text — see BackupScreen's header note);
// FieldInput's focused gold border has no renderer focus callback, so the
// shared field box is used unfocused-styled.

const PREVIEWABLE_MIME_TYPES = new Set(["application/pdf", "text/html", "application/xhtml+xml"]);
const isPreviewable = (mimeType: string) =>
  mimeType.startsWith("image/") || PREVIEWABLE_MIME_TYPES.has(mimeType);

type Props = {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
};

export function AddDocumentSheet({ visible, onClose, onSaved }: Props) {
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [folder, setFolder] = useState("");
  const [hasExpiry, setHasExpiry] = useState(false);
  const [expiryDate, setExpiryDate] = useState("");
  const [pickedAsset, setPickedAsset] = useState<PickedAsset | null>(null);
  const [isPreviewVisible, setIsPreviewVisible] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [existingFolders, setExistingFolders] = useState<string[]>([]);
  // The renderer's TextInput is uncontrolled: seedKey/folderSeed remounts
  // push the seeded values in (same pattern as edit-document-sheet).
  const [seedKey, setSeedKey] = useState(0);
  const [folderSeed, setFolderSeed] = useState(0);

  useEffect(() => {
    if (!visible) return;
    setName("");
    setNote("");
    setFolder("");
    setHasExpiry(false);
    setExpiryDate("");
    setPickedAsset(null);
    setSeedKey((k) => k + 1);
    setFolderSeed((k) => k + 1);
  }, [visible]);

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

  const isComplete = name.trim().length > 0 && pickedAsset != null;

  const showFailure = (err: unknown, fallback: string) => {
    haptic.error();
    showError({ message: err instanceof Error ? err.message : fallback });
  };

  const handleSave = async () => {
    if (!pickedAsset || isSaving) return;
    setIsSaving(true);
    try {
      const bytes = await new File(pickedAsset.uri).bytes();
      await addVaultDocument({
        name: name.trim(),
        file_name: pickedAsset.fileName,
        mime_type: pickedAsset.mimeType,
        bytes,
        expiry_date: hasExpiry && expiryDate ? expiryDate : null,
        note: note.trim() || null,
        folder: folder.trim() || null,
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
      setPickedAsset({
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
      setPickedAsset({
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
      setPickedAsset({
        uri: asset.uri,
        fileName: asset.name,
        mimeType: asset.mimeType ?? "application/octet-stream",
      });
    } catch (err) {
      showFailure(err, "Couldn't choose a file");
    }
  };

  const handleDownloadPicked = async () => {
    if (!pickedAsset || isSaving) return;
    try {
      await Share.share({ url: pickedAsset.uri, title: "Download selected file" });
    } catch (err) {
      showFailure(err, "Can't save file");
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
          title="Add Document"
          subtitle="Store an identity, insurance, or warranty document"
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

              {pickedAsset ? (
                <View layout={{ marginBottom: 24 }}>
                  <AppText {...fieldLabelText()}>Selected File</AppText>
                  <PickedFileRow
                    fileName={pickedAsset.fileName}
                    mimeType={pickedAsset.mimeType}
                    marginBottom={12}
                    onRemove={() => setPickedAsset(null)}
                  />
                  <View layout={{ flexDirection: "row", gap: 8 }}>
                    {isPreviewable(pickedAsset.mimeType) ? (
                      <VaultOutlineButton
                        icon="eye-outline"
                        iconSize={16}
                        label="Preview"
                        disabled={isSaving}
                        onPress={() => setIsPreviewVisible(true)}
                      />
                    ) : null}
                    <VaultOutlineButton
                      icon="download-outline"
                      iconSize={16}
                      label="Download"
                      disabled={isSaving}
                      onPress={() => void handleDownloadPicked()}
                    />
                  </View>
                </View>
              ) : (
                <View layout={{ marginBottom: 24 }}>
                  <AppText {...fieldLabelText()}>Capture</AppText>
                  <CaptureButtons
                    disabled={isSaving}
                    onCamera={() => void handleTakePhoto()}
                    onPhoto={() => void handleChoosePhoto()}
                    onFile={() => void handleChooseDocument()}
                  />
                </View>
              )}

              <SilverButton
                label={isSaving ? "Saving" : "Save Document"}
                variant="primary"
                full
                loading={isSaving}
                disabled={!isComplete || isSaving}
                accessibilityLabel="Save Document"
                onPress={() => void handleSave()}
              />
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <DocumentPreviewModal
        visible={isPreviewVisible}
        uri={pickedAsset?.uri ?? null}
        mimeType={pickedAsset?.mimeType ?? null}
        onClose={() => setIsPreviewVisible(false)}
      />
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
