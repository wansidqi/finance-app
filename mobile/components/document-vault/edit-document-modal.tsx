import { calendarDateToIso, DateField, isoToCalendarDate } from "@/components/date-field";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { VaultDocumentInterface } from "@/interface/document-vault";
import { useGetVaultDocuments, useUpdateVaultDocument } from "@/services/vault";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useMemo, useState } from "react";
import { SilverButton } from "@/components/silver/silver-button";
import { Sheet } from "@/components/silver/sheet";
import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { Alert, Modal, ScrollView, Text, TextInput, TextInputProps, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";


type PickedAsset = { uri: string; fileName: string; mimeType: string };

type Props = {
  doc: VaultDocumentInterface | null;
  onClose: () => void;
};

/**
 * Edits a document's metadata (name/folder/note/expiry) in place. The
 * underlying file can optionally be replaced via the same capture pickers
 * used when adding a document — left untouched otherwise.
 */
export function EditDocumentModal({ doc, onClose }: Props) {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [folder, setFolder] = useState("");
  const [hasExpiry, setHasExpiry] = useState(false);
  const [expiryDate, setExpiryDate] = useState<Date | null>(null);
  const [replacementAsset, setReplacementAsset] = useState<PickedAsset | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const { mutateAsync: updateDocument } = useUpdateVaultDocument();
  const { data: existingDocuments = [] } = useGetVaultDocuments();
  const { error, isVisible, hideError, showError } = useErrorModal();
  const { height } = useWindowDimensions();

  const existingFolders = useMemo(() => {
    const names = existingDocuments.map((d) => d.folder).filter((f): f is string => !!f);
    return Array.from(new Set(names)).sort();
  }, [existingDocuments]);

  useEffect(() => {
    if (!doc) return;
    setName(doc.name);
    setNote(doc.note ?? "");
    setFolder(doc.folder ?? "");
    setHasExpiry(!!doc.expiry_date);
    setExpiryDate(doc.expiry_date ? isoToCalendarDate(doc.expiry_date) : null);
    setReplacementAsset(null);
  }, [doc]);

  const isComplete = name.trim().length > 0;

  const handleSave = async () => {
    if (!doc) return;
    setIsSaving(true);
    try {
      await updateDocument({
        id: doc.id,
        name: name.trim(),
        expiry_date: hasExpiry && expiryDate ? calendarDateToIso(expiryDate) : null,
        note: note.trim() || null,
        folder: folder.trim() || null,
        file: replacementAsset
          ? { uri: replacementAsset.uri, file_name: replacementAsset.fileName, mime_type: replacementAsset.mimeType }
          : null,
      });
      haptic.success();
      onClose();
    } catch (err: any) {
      haptic.error();
      showError(err?.response?.data ?? { message: err?.message ?? "Failed to save document" });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTakePhoto = async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Camera access needed", "Enable camera access to photograph a document.");
      return;
    }
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7 });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setReplacementAsset({
      uri: asset.uri,
      fileName: asset.fileName ?? `document-${Date.now()}.jpg`,
      mimeType: asset.mimeType ?? "image/jpeg",
    });
  };

  const handleChoosePhoto = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Photo access needed", "Enable photo library access to attach a document.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({ quality: 0.7 });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setReplacementAsset({
      uri: asset.uri,
      fileName: asset.fileName ?? `document-${Date.now()}.jpg`,
      mimeType: asset.mimeType ?? "image/jpeg",
    });
  };

  const handleChooseDocument = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: "*/*" });
    if (result.canceled || !result.assets[0]) return;
    const asset = result.assets[0];
    setReplacementAsset({
      uri: asset.uri,
      fileName: asset.name,
      mimeType: asset.mimeType ?? "application/octet-stream",
    });
  };


  return (
    <Modal visible={!!doc} transparent animationType="slide">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
          <Sheet
            title="Edit Document"
            subtitle="Update the name, folder, note, or expiry"
            onClose={onClose}
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 4 }}
              style={{ maxHeight: height * 0.66 }}
              keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
            >
              <View className="mb-4">
                <Text className={labelClass}>Name</Text>
                <FieldInput
                  placeholder='e.g., "MyKad", "Takaful Policy #4821"'
                  value={name}
                  onChangeText={setName}
                />
              </View>

              <View className="mb-4">
                <Text className={labelClass}>
                  Folder (optional)
                </Text>
                <FieldInput placeholder='e.g., "IC", "Project A"' value={folder} onChangeText={setFolder} />
                {existingFolders.length > 0 && (
                  <View className="flex-row flex-wrap gap-2 mt-2">
                    {existingFolders.map((f) => (
                      <TouchableOpacity
                        activeOpacity={PRESSED_OPACITY}
                        key={f}
                        accessibilityRole="button"
                        accessibilityLabel={`Use folder ${f}`}
                        accessibilityState={{ selected: folder === f }}
                        onPress={() => {
                          haptic.select();
                          setFolder(f);
                        }}
                        className={`rounded-full border px-4 min-h-[44px] justify-center ${
                          folder === f ? "bg-verdigris-deep border-gold" : "border-verdigris-deep"
                        }`}
                      >
                        <Text maxFontSizeMultiplier={1.3}
                          className={`font-sans text-[14px] leading-[20px] ${
                            folder === f ? "text-ink-bright" : "text-ink"
                          }`}
                        >
                          {f}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>

              <View className="mb-4">
                <Text className={labelClass}>
                  Note (optional)
                </Text>
                <FieldInput placeholder="Any extra detail" value={note} onChangeText={setNote} />
              </View>

              <View className="mb-6">
                <View className="flex-row items-center justify-between mb-1">
                  <Text className="font-sans-semibold text-[12px] leading-[16px] text-ink-soft">Expiry Date</Text>
                  <TouchableOpacity
                    activeOpacity={PRESSED_OPACITY}
                    onPress={() => {
                      haptic.select();
                      setHasExpiry(!hasExpiry);
                      if (!hasExpiry && !expiryDate) setExpiryDate(isoToCalendarDate(new Date().toISOString()));
                    }}
                    accessibilityRole="switch"
                    accessibilityLabel="Document has an expiry date"
                    accessibilityState={{ checked: hasExpiry }}
                    className="min-h-[44px] justify-center"
                  >
                    <View
                      className={`rounded-full border px-4 py-1 ${
                        hasExpiry ? "bg-verdigris-deep border-gold" : "border-verdigris-deep"
                      }`}
                    >
                      <Text maxFontSizeMultiplier={1.3}
                        className={`font-sans-semibold text-[14px] leading-[20px] ${
                          hasExpiry ? "text-ink-bright" : "text-ink"
                        }`}
                      >
                        {hasExpiry ? "On" : "None"}
                      </Text>
                    </View>
                  </TouchableOpacity>
                </View>
                {hasExpiry && <DateField value={expiryDate} onChange={setExpiryDate} accentColor={palette.verdigrisLt} />}
              </View>

              <View className="mb-6">
                <Text className={labelClass}>File</Text>
                {replacementAsset ? (
                  <View className="rounded-2xl border border-verdigris-deep bg-ground-hi px-4 min-h-[52px] flex-row items-center gap-3">
                    <Ionicons
                      name={replacementAsset.mimeType.startsWith("image/") ? "image-outline" : "document-text-outline"}
                      size={18}
                      color={palette.ink}
                    />
                    <Text className="flex-1 font-sans text-[15px] leading-[22px] text-ink" numberOfLines={1}>
                      {replacementAsset.fileName}
                    </Text>
                    <TouchableOpacity
                      activeOpacity={PRESSED_OPACITY}
                      onPress={() => setReplacementAsset(null)}
                      hitSlop={12}
                      accessibilityRole="button"
                      accessibilityLabel="Remove replacement file"
                    >
                      <Ionicons name="close-circle" size={22} color={palette.inkSoft} />
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <View className="rounded-2xl border border-verdigris-deep bg-ground-hi px-4 min-h-[52px] flex-row items-center gap-3 mb-3">
                      <Ionicons
                        name={doc?.mime_type.startsWith("image/") ? "image-outline" : "document-text-outline"}
                        size={18}
                        color={palette.ink}
                      />
                      <Text className="flex-1 font-sans text-[15px] leading-[22px] text-ink" numberOfLines={1}>
                        {doc?.file_name}
                      </Text>
                    </View>
                    <Text className={labelClass}>
                      Replace file (optional)
                    </Text>
                    <View className="flex-row gap-2">
                      <TouchableOpacity
                        activeOpacity={PRESSED_OPACITY}
                        onPress={handleTakePhoto}
                        accessibilityRole="button"
                        accessibilityLabel="Take a photo"
                        className="flex-1 flex-row items-center justify-center gap-1.5 min-h-[44px] rounded-2xl border border-verdigris-deep"
                      >
                        <Ionicons name="camera-outline" size={18} color={palette.ink} />
                        <Text className="font-sans-semibold text-[15px] leading-[20px] text-ink">Camera</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        activeOpacity={PRESSED_OPACITY}
                        onPress={handleChoosePhoto}
                        accessibilityRole="button"
                        accessibilityLabel="Choose a photo"
                        className="flex-1 flex-row items-center justify-center gap-1.5 min-h-[44px] rounded-2xl border border-verdigris-deep"
                      >
                        <Ionicons name="image-outline" size={18} color={palette.ink} />
                        <Text className="font-sans-semibold text-[15px] leading-[20px] text-ink">Photo</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        activeOpacity={PRESSED_OPACITY}
                        onPress={handleChooseDocument}
                        accessibilityRole="button"
                        accessibilityLabel="Choose a file"
                        className="flex-1 flex-row items-center justify-center gap-1.5 min-h-[44px] rounded-2xl border border-verdigris-deep"
                      >
                        <Ionicons name="document-attach-outline" size={18} color={palette.ink} />
                        <Text className="font-sans-semibold text-[15px] leading-[20px] text-ink">File</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )}
              </View>

              <SilverButton
                label={isSaving ? "Saving..." : "Save Changes"}
                variant="primary"
                full
                onPress={handleSave}
                disabled={!isComplete || isSaving}
              />
            </ScrollView>
          </Sheet>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function FieldInput(props: TextInputProps) {
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      {...props}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
      placeholderTextColor={palette.inkFaint}
      className={`${fieldClass.replace("border-verdigris-deep", focused ? "border-gold" : "border-verdigris-deep")}`}
    />
  );
}
