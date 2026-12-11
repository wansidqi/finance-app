import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { VaultDocumentInterface } from "@/interface/document-vault";
import { useDeleteVaultDocument, useGetVaultDocuments, getVaultDocumentData } from "@/services/vault";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { useMemo, useState } from "react";
import { HeroCard } from "@/components/silver/hero-card";
import { PageAddButton } from "@/components/silver/page-add";
import { Plate } from "@/components/silver/plate";
import { Seal } from "@/components/silver/seal";
import { useRouter } from "expo-router";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { SilverButton } from "@/components/silver/silver-button";
import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
import { VaultHeroSkeleton, VaultSkeletonLoader } from "./skeleton-loader";
import {
  Alert,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, { FadeIn, FadeOut, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { AddDocumentModal } from "./add-document-modal";
import { EditDocumentModal } from "./edit-document-modal";
import { DocumentPreviewModal } from "./preview-modal";

// Scratch space for a document's bytes while it's open for previewing/
// downloading — overwritten on every open, never relied on to persist.
const VIEW_DIR = new Directory(Paths.cache, "vault-document-view");

const PREVIEWABLE_MIME_TYPES = new Set(["application/pdf", "text/html", "application/xhtml+xml"]);
const isPreviewable = (mimeType: string) =>
  mimeType.startsWith("image/") || PREVIEWABLE_MIME_TYPES.has(mimeType);

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function daysUntil(dateIso: string): number {
  const ms = new Date(dateIso).getTime() - Date.now();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}

type FolderGroup = { folder: string; docs: VaultDocumentInterface[] };

// Same shape as Assets' platform grouping — a freeform tag on each row,
// grouped client-side rather than a separate folders table.
function groupByFolder(docs: VaultDocumentInterface[]): {
  groups: FolderGroup[];
  ungrouped: VaultDocumentInterface[];
} {
  const map = new Map<string, VaultDocumentInterface[]>();
  const ungrouped: VaultDocumentInterface[] = [];

  for (const doc of docs) {
    const folder = doc.folder?.trim();
    if (!folder) {
      ungrouped.push(doc);
      continue;
    }
    if (!map.has(folder)) map.set(folder, []);
    map.get(folder)!.push(doc);
  }

  const groups = Array.from(map.entries())
    .map(([folder, groupDocs]) => ({ folder, docs: groupDocs }))
    .sort((a, b) => a.folder.localeCompare(b.folder));

  return { groups, ungrouped };
}

export function DocumentVault() {
  const router = useRouter();
  const { data = [], isLoading } = useGetVaultDocuments();
  const { mutateAsync: deleteDocument, isPending: isDeleting } = useDeleteVaultDocument();

  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const loading = isLoading || previewSkeleton;
  const [query, setQuery] = useState("");
  const [modalVisible, setModalVisible] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [editingDoc, setEditingDoc] = useState<VaultDocumentInterface | null>(null);
  const [viewing, setViewing] = useState<{ uri: string; mimeType: string } | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const reduceMotion = useReducedMotion();
  const layout = reduceMotion ? undefined : LinearTransition.duration(duration.base).easing(easeOut);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return data;
    return data.filter(
      (d) => d.name.toLowerCase().includes(q) || (d.note ?? "").toLowerCase().includes(q),
    );
  }, [data, query]);

  // Grouping by folder only makes sense while browsing — an active search
  // is hunting for one specific item, so show flat matches instead.
  const { groups, ungrouped } = useMemo(
    () => (query.trim() ? { groups: [], ungrouped: filtered } : groupByFolder(filtered)),
    [filtered, query],
  );

  const writeToScratchFile = async (doc: VaultDocumentInterface) => {
    const full = await getVaultDocumentData(doc.id);
    if (!full) return null;

    if (!VIEW_DIR.exists) VIEW_DIR.create({ intermediates: true, idempotent: true });
    const file = new File(VIEW_DIR, full.file_name);
    if (file.exists) file.delete();
    file.write(full.data);
    return { file, mimeType: full.mime_type };
  };

  const handlePreview = async (doc: VaultDocumentInterface) => {
    setBusyId(doc.id);
    try {
      const written = await writeToScratchFile(doc);
      if (!written) return;

      if (isPreviewable(written.mimeType)) {
        setViewing({ uri: written.file.uri, mimeType: written.mimeType });
      } else {
        Alert.alert(
          "No in-app preview",
          "This file type can't be previewed in the app — use Download instead.",
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDownload = async (doc: VaultDocumentInterface) => {
    setBusyId(doc.id);
    try {
      const written = await writeToScratchFile(doc);
      if (!written) return;

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(written.file.uri, { mimeType: written.mimeType });
      } else {
        Alert.alert("Can't save file", "No app is available on this device to save this file.");
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (deletingId == null) return;
    await deleteDocument(deletingId);
    setDeletingId(null);
  };

  const toggleFolder = (folder: string) => {
    haptic.select();
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };

  const allFoldersCollapsed = groups.length > 0 && groups.every((g) => collapsedFolders.has(g.folder));
  const toggleAllFolders = () => {
    haptic.select();
    setCollapsedFolders(allFoldersCollapsed ? new Set() : new Set(groups.map((g) => g.folder)));
  };

  const total = data.length;
  const soonest = useMemo(() => {
    let best: { doc: VaultDocumentInterface; days: number } | null = null;
    for (const d of data) {
      if (!d.expiry_date) continue;
      const days = daysUntil(d.expiry_date);
      if (days < 0) continue;
      if (!best || days < best.days) best = { doc: d, days };
    }
    return best;
  }, [data]);
  const verdictLine = soonest
    ? `${soonest.doc.name} expires ${soonest.days === 0 ? "today" : `in ${soonest.days} ${soonest.days === 1 ? "day" : "days"}`}.`
    : total === 0
      ? "Nothing stored yet."
      : "None expiring.";

  return (
    <ScreenFrame
      title="Document vault"
      onBack={() => router.back()}
      dock={false}
      right={
        <>
          <DevTools>
            <AllDevTools skeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }} />
          </DevTools>
          <PageAddButton label="Add document" onPress={() => setModalVisible(true)} keepInTab />
        </>
      }
    >
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      >
        {loading ? (
          <VaultHeroSkeleton />
        ) : (
          <HeroCard>
            <Text className="font-sans-medium text-[14px] leading-5 text-ink">Documents</Text>
            <View className="mt-1">
              <VerdictFigure unit={null} amount={String(total)} />
            </View>
            <Text className="mt-3 font-sans text-[14px] leading-5 text-ink" numberOfLines={2}>
              {verdictLine}
            </Text>
          </HeroCard>
        )}

        <View
          className="mt-6 min-h-[48px] flex-row items-center gap-2 rounded-2xl border px-3.5"
          style={{ borderColor: palette.hairline, backgroundColor: palette.plate }}
        >
          <Ionicons name="search" size={16} color={palette.inkSoft} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name or note"
            placeholderTextColor={palette.inkFaint}
            accessibilityLabel="Search documents"
            className="flex-1 font-sans text-[15px] leading-[22px] text-ink"
          />
          {query.length > 0 && (
            <TouchableOpacity
              onPress={() => setQuery("")}
              hitSlop={12}
              activeOpacity={PRESSED_OPACITY}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={palette.inkSoft} />
            </TouchableOpacity>
          )}
        </View>

        {loading ? (
          <VaultSkeletonLoader />
        ) : filtered.length > 0 ? (
          <View className="mt-6">
            <View className="mb-3 flex-row items-center justify-between">
              <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">
                {query.trim() ? "Matches" : "Your documents"}
              </Text>
              {groups.length > 0 && (
                <TouchableOpacity
                  onPress={toggleAllFolders}
                  accessibilityRole="button"
                  accessibilityLabel={allFoldersCollapsed ? "Expand all folders" : "Collapse all folders"}
                  className="min-h-[44px] justify-center"
                  hitSlop={8}
                  activeOpacity={PRESSED_OPACITY}
                >
                  <Text className="font-sans-semibold text-[14px] leading-[20px] text-verdigris-lt" maxFontSizeMultiplier={1.3}>
                    {allFoldersCollapsed ? "Expand all" : "Collapse all"}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            {groups.map((group) => {
              const isCollapsed = collapsedFolders.has(group.folder);
              return (
                <Animated.View key={group.folder} layout={layout} className="mb-3">
                  <Plate padded={false}>
                    <TouchableOpacity
                      onPress={() => toggleFolder(group.folder)}
                      accessibilityRole="button"
                      accessibilityLabel={`Folder ${group.folder}, ${group.docs.length} ${group.docs.length === 1 ? "document" : "documents"}`}
                      className="min-h-[52px] flex-row items-center gap-2 px-[18px]"
                      activeOpacity={PRESSED_OPACITY}
                      accessibilityState={{ expanded: !isCollapsed }}
                    >
                      <Text className="font-sans-semibold text-[16px] leading-6 text-ink-bright">{group.folder}</Text>
                      <Text className="flex-1 font-sans text-[12px] leading-[16px] text-ink-soft" maxFontSizeMultiplier={1.3}>
                        {group.docs.length} {group.docs.length === 1 ? "document" : "documents"}
                      </Text>
                      <Ionicons
                        name={isCollapsed ? "chevron-forward" : "chevron-down"}
                        size={16}
                        color={palette.gold}
                      />
                    </TouchableOpacity>
                    {!isCollapsed && (
                      <Animated.View
                        entering={FadeIn.duration(duration.base)}
                        exiting={FadeOut.duration(duration.fast)}
                      >
                        {group.docs.map((doc) => (
                          <DocumentListItem
                            key={doc.id}
                            doc={doc}
                            isBusy={busyId === doc.id}
                            onPreview={() => handlePreview(doc)}
                            onDownload={() => handleDownload(doc)}
                            onEdit={() => setEditingDoc(doc)}
                            onDelete={() => setDeletingId(doc.id)}
                          />
                        ))}
                      </Animated.View>
                    )}
                  </Plate>
                </Animated.View>
              );
            })}

            {ungrouped.length > 0 && (
              <Plate padded={false}>
                {groups.length > 0 && (
                  <View className="min-h-[52px] justify-center px-[18px]">
                    <Text className="font-sans-semibold text-[16px] leading-6 text-ink-bright">Unfiled</Text>
                  </View>
                )}
                {ungrouped.map((doc) => (
                  <DocumentListItem
                    key={doc.id}
                    doc={doc}
                    isBusy={busyId === doc.id}
                    onPreview={() => handlePreview(doc)}
                    onDownload={() => handleDownload(doc)}
                    onEdit={() => setEditingDoc(doc)}
                    onDelete={() => setDeletingId(doc.id)}
                  />
                ))}
              </Plate>
            )}
          </View>
        ) : (
          <Plate className="mt-6">
            <Text className="font-sans text-[14px] leading-[20px] text-ink-soft">
              {query
                ? "No matches."
                : "No documents yet. Your IC, passport or insurance policies will appear here, stored on this device."}
            </Text>
            {!query && (
              <View className="mt-4">
                <SilverButton label="Add a document" variant="secondary" onPress={() => setModalVisible(true)} />
              </View>
            )}
          </Plate>
        )}
      </ScrollView>

      <AddDocumentModal visible={modalVisible} onClose={() => setModalVisible(false)} />

      <EditDocumentModal doc={editingDoc} onClose={() => setEditingDoc(null)} />

      <ConfirmDeleteModal
        visible={deletingId != null}
        title="Delete this document?"
        description="This can't be undone."
        onCancel={() => setDeletingId(null)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
      />

      <DocumentPreviewModal
        visible={!!viewing}
        uri={viewing?.uri ?? null}
        mimeType={viewing?.mimeType ?? null}
        onClose={() => setViewing(null)}
      />
    </ScreenFrame>
  );
}

function typeLabel(mime: string): string {
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("image/")) return "Image";
  if (mime === "text/html" || mime === "application/xhtml+xml") return "Web page";
  return "File";
}

function DocumentListItem({
  doc,
  isBusy,
  onPreview,
  onDownload,
  onEdit,
  onDelete,
}: {
  doc: VaultDocumentInterface;
  isBusy: boolean;
  onPreview: () => void;
  onDownload: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const layout = reduceMotion ? undefined : LinearTransition.duration(duration.base).easing(easeOut);
  const expiryDays = doc.expiry_date ? daysUntil(doc.expiry_date) : null;
  const isExpired = expiryDays !== null && expiryDays < 0;
  const isExpiringSoon = expiryDays !== null && expiryDays >= 0 && expiryDays <= 30;

  const expiryLabel = isExpired
    ? `Expired ${Math.abs(expiryDays!)}d ago`
    : expiryDays === 0
      ? "Expires today"
      : expiryDays !== null
        ? `Expires in ${expiryDays}d`
        : null;

  const actionClass = "font-sans-semibold text-[14px] leading-[20px] text-verdigris-lt";

  return (
    <Animated.View
      layout={layout}
      className="border-t px-[18px] py-3.5"
      style={{ borderTopColor: palette.hairlineSoft }}
    >
      <Text className="font-sans-semibold text-[15px] leading-[20px] text-ink" numberOfLines={1}>
        {doc.name}
      </Text>
      <View className="mt-1 flex-row flex-wrap items-center gap-x-2 gap-y-1">
        <Text className="font-sans text-[14px] leading-[20px] text-ink-soft" maxFontSizeMultiplier={1.3}>
          {typeLabel(doc.mime_type)} · {formatSize(doc.size_bytes)}
        </Text>
        {expiryLabel && isExpiringSoon ? (
          <Seal label={expiryLabel} delay={0} />
        ) : expiryLabel ? (
          <Text
            className={`font-sans text-[14px] leading-[20px] ${isExpired ? "text-ember" : "text-verdigris-lt"}`}
            maxFontSizeMultiplier={1.3}
          >
            {expiryLabel}
          </Text>
        ) : null}
      </View>
      {!!doc.note && (
        <Text className="mt-1 font-sans text-[14px] leading-[20px] text-ink-soft" numberOfLines={2}>
          {doc.note}
        </Text>
      )}

      <View className="mt-1 flex-row items-center gap-5">
        <TouchableOpacity
          onPress={onPreview}
          accessibilityRole="button"
          accessibilityLabel={`Preview ${doc.name}`}
          disabled={isBusy}
          activeOpacity={PRESSED_OPACITY}
          className="min-h-[44px] justify-center"
        >
          <Text className={actionClass} maxFontSizeMultiplier={1.3}>Preview</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onDownload}
          accessibilityRole="button"
          accessibilityLabel={`Download ${doc.name}`}
          disabled={isBusy}
          activeOpacity={PRESSED_OPACITY}
          className="min-h-[44px] justify-center"
        >
          <Text className={actionClass} maxFontSizeMultiplier={1.3}>Download</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onEdit}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${doc.name}`}
          disabled={isBusy}
          activeOpacity={PRESSED_OPACITY}
          className="min-h-[44px] justify-center"
        >
          <Text className={actionClass} maxFontSizeMultiplier={1.3}>Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onDelete}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${doc.name}`}
          disabled={isBusy}
          activeOpacity={PRESSED_OPACITY}
          className="ml-auto min-h-[44px] justify-center"
        >
          <Text className="font-sans-semibold text-[14px] leading-[20px] text-ember" maxFontSizeMultiplier={1.3}>
            Delete
          </Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}
