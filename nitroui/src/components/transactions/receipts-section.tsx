import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Image, TapGestureRecognizer, View, type ViewProps } from "nitro-ui-renderer";
import { ImageLoader } from "nitro-ui-renderer/hybrids";
import { launchCameraAsync, launchImageLibraryAsync } from "nitro-ui-image-picker";
import { Share } from "nitro-ui-share";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { ReceiptAttachmentInterface } from "../../interface/receipt";
import {
  getReceiptData,
  useAddReceipt,
  useDeleteReceipt,
  useGetReceiptsByTransaction,
} from "../../services/receipt";
import { getDocumentAsync } from "../../platform/document-picker";
import { Directory, File, Paths } from "../../platform/file-system";
import { PdfViewer } from "../../platform/pdf-viewer";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { AppText } from "../silver/app-text";
import { errorText, hintText } from "../silver/field-styles";
import { SilverIcon } from "../silver/silver-icon";

/**
 * Receipts area of the transaction sheet, ported from
 * mobile/components/transactions/receipts-section.tsx.
 *
 * Layout mirrors mobile exactly: one header row (title + count on the left,
 * three 44pt attach icon buttons on the right), then hairline-divided rows
 * whose open area shows a file icon + name/size, with 44pt download and
 * delete icon buttons.
 *
 * Port notes vs mobile:
 * - Attach sources: photo library + camera via nitro-ui-image-picker
 *   (`launchImageLibraryAsync` / `launchCameraAsync`, quality 0.7 like
 *   mobile) and PDF/image files via the app-documentpicker wrapper
 *   (`getDocumentAsync`), matching mobile's three attach buttons.
 * - View: mobile opens a DocumentPreviewModal; nitro has no modal preview,
 *   so tapping a row opens an inline preview under the list (images via a
 *   renderer `ImageLoader` fed `getReceiptData` bytes, PDFs staged to a
 *   cache file and rendered with the native `PdfViewer` — the trick
 *   VaultScreen uses). Other types show a size note in the preview; the
 *   row's download button is the way to share those out.
 * - Download: mobile stages the bytes to a scratch file and shares it.
 *   nitro-ui-share has no file API, so the staged cache file's URI is
 *   offered via `Share.share({ url, title })` (the BackupScreen pattern).
 * - Delete confirmation: when the parent passes `onDeleteRequest` (the
 *   transaction sheet does), it owns the ConfirmDeleteModal as a sibling
 *   AFTER SheetHost so the overlay paints above the sheet scrim; its delete
 *   mutation invalidates this list's query. Standalone use falls back to an
 *   internal ConfirmDeleteModal.
 * - Data is react-query (mobile parity): useGetReceiptsByTransaction reads,
 *   useAddReceipt/useDeleteReceipt write and invalidate; getReceiptData
 *   (binary fetch for preview/share) stays a direct call from services/receipt.
 * - Attach/download/delete errors are non-fatal: they render inline under
 *   the header row (mobile used Alert) and never touch the surrounding
 *   save flow.
 * - Mobile's per-row opening spinner has no renderer equivalent (there is
 *   no ActivityIndicator); the row's buttons disable while a download is
 *   being staged instead.
 */

type Props = {
  /** Null while a new transaction hasn't been saved yet — attaching in that
   *  state calls onRequireTransactionId to create it on the fly (the mobile
   *  draft flow; see ensureDraftTransaction in transaction-sheet.tsx). */
  transactionId: number | null;
  onRequireTransactionId?: () => Promise<number>;
  /** Parent-owned delete confirmation (see header note). */
  onDeleteRequest?: (receipt: ReceiptAttachmentInterface) => void;
};

type Picked = { uri: string; fileName: string; mimeType: string };

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function ReceiptsSection({ transactionId, onRequireTransactionId, onDeleteRequest }: Props) {
  const { data: receipts = [], isLoading: loading, isError, error: queryError } = useGetReceiptsByTransaction(transactionId);
  const { mutateAsync: addReceipt } = useAddReceipt();
  const { mutateAsync: deleteReceipt } = useDeleteReceipt(transactionId ?? 0);
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [viewingId, setViewingId] = useState<number | null>(null);
  // Derived from the (query-backed) list, so a delete — ours or the parent's,
  // via invalidation — closes a preview of the removed receipt by itself.
  const viewing = receipts.find((r) => r.id === viewingId) ?? null;
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  // A new transaction context starts clean: no stale preview or action error.
  // (The query is disabled for a null transactionId, so `receipts` is [].)
  useEffect(() => {
    setViewingId(null);
    setAttachError(null);
  }, [transactionId]);

  const resolveTransactionId = async (): Promise<number> => {
    if (transactionId != null) return transactionId;
    if (!onRequireTransactionId) throw new Error("Fill in the required fields first, then attach a receipt.");
    return onRequireTransactionId();
  };

  const attachPicked = async (picked: Picked[]) => {
    if (picked.length === 0) return;
    // Resolve/create the transaction only after a real pick, so cancelling
    // the picker never leaves a draft behind (mobile's order too).
    const id = await resolveTransactionId();
    for (const asset of picked) {
      // The mutation reads the file's bytes itself and invalidates the list.
      await addReceipt({
        transaction_id: id,
        uri: asset.uri,
        file_name: asset.fileName,
        mime_type: asset.mimeType,
      });
    }
    haptic.success();
  };

  const runAttach = (pick: () => Promise<Picked[]>) => {
    if (attaching) return;
    setAttaching(true);
    setAttachError(null);
    (async () => {
      try {
        const picked = await pick();
        await attachPicked(picked);
      } catch (err) {
        haptic.error();
        setAttachError(errorMessage(err));
      } finally {
        setAttaching(false);
      }
    })();
  };

  const handleChoosePhoto = () =>
    runAttach(async () => {
      const result = await launchImageLibraryAsync({ allowsMultipleSelection: true, quality: 0.7 });
      if (result.canceled) return [];
      return result.assets.map((a) => ({
        uri: a.uri,
        fileName: a.fileName ?? `receipt-${Date.now()}.jpg`,
        mimeType: a.mimeType ?? "image/jpeg",
      }));
    });

  const handleTakePhoto = () =>
    runAttach(async () => {
      const result = await launchCameraAsync({ quality: 0.7 });
      if (result.canceled || !result.assets[0]) return [];
      const asset = result.assets[0];
      return [
        {
          uri: asset.uri,
          fileName: asset.fileName ?? `receipt-${Date.now()}.jpg`,
          mimeType: asset.mimeType ?? "image/jpeg",
        },
      ];
    });

  const handleChooseDocument = () =>
    runAttach(async () => {
      const result = await getDocumentAsync({ type: ["application/pdf", "image/*"], multiple: true });
      if (result.canceled) return [];
      return result.assets.map((a) => ({
        uri: a.uri,
        fileName: a.name,
        mimeType: a.mimeType ?? "application/octet-stream",
      }));
    });

  /** Stage the receipt's bytes to the scratch cache file (mobile's VIEW_DIR), for preview/share. */
  const writeToScratchFile = async (receipt: ReceiptAttachmentInterface) => {
    const full = await getReceiptData(receipt.id);
    if (!full) throw new Error("Receipt not found");
    const dir = new Directory(Paths.cache, "receipt-view");
    await dir.create({ intermediates: true });
    const file = new File(dir, full.file_name);
    await file.write(full.data);
    return file;
  };

  const handleDownload = (receipt: ReceiptAttachmentInterface) => {
    if (downloadingId != null) return;
    setDownloadingId(receipt.id);
    setAttachError(null);
    (async () => {
      try {
        const file = await writeToScratchFile(receipt);
        await Share.share({ url: file.uri, title: receipt.file_name });
      } catch (err) {
        haptic.error();
        setAttachError(errorMessage(err));
      } finally {
        setDownloadingId(null);
      }
    })();
  };

  const requestDelete = (receipt: ReceiptAttachmentInterface) => {
    if (onDeleteRequest) {
      onDeleteRequest(receipt);
    } else {
      setDeletingId(receipt.id);
    }
  };

  const handleDelete = () => {
    if (deletingId == null || deleting) return;
    setDeleting(true);
    (async () => {
      try {
        await deleteReceipt(deletingId);
        haptic.success();
        if (viewingId === deletingId) setViewingId(null);
        setDeletingId(null);
      } catch (err) {
        haptic.error();
        setAttachError(errorMessage(err));
        setDeletingId(null);
      } finally {
        setDeleting(false);
      }
    })();
  };

  // Load failures surface where the old effect-load put them: inline, as an
  // attach error. Action errors (attach/download/delete) take precedence.
  const shownAttachError = attachError ?? (isError && !attaching ? errorMessage(queryError) : null);

  // Mobile's status line: blank (a space) while the list loads.
  const statusText = attaching
    ? "Attaching..."
    : loading
      ? " "
      : receipts.length === 0
        ? "None attached"
        : `${receipts.length} attached`;

  return (
    <View>
      {/* One row: what it is and how many, then the three ways to attach. */}
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View layout={{ flex: 1 }}>
          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink}>
            Receipts
          </AppText>
          <AppText fontSize={12} lineHeight={16} color={palette.inkSoft}>
            {statusText}
          </AppText>
        </View>
        <AttachButton icon="camera-outline" onPress={handleTakePhoto} disabled={attaching} />
        <AttachButton icon="image-outline" onPress={handleChoosePhoto} disabled={attaching} />
        <AttachButton icon="document-attach-outline" onPress={handleChooseDocument} disabled={attaching} />
      </View>

      {shownAttachError ? <AppText {...errorText()}>{shownAttachError}</AppText> : null}

      {loading || receipts.length === 0 ? null : (
        <View>
          {receipts.map((receipt) => (
            <ReceiptRow
              key={receipt.id}
              receipt={receipt}
              busy={downloadingId === receipt.id}
              onOpen={() => setViewingId(receipt.id)}
              onDownload={() => handleDownload(receipt)}
              onDelete={() => requestDelete(receipt)}
            />
          ))}
        </View>
      )}

      {viewing ? <ReceiptPreview receipt={viewing} onClose={() => setViewingId(null)} /> : null}

      {onDeleteRequest ? null : (
        <ConfirmDeleteModal
          visible={deletingId != null}
          title="Delete this receipt?"
          description="This can't be undone."
          onCancel={() => setDeletingId(null)}
          onConfirm={handleDelete}
          isLoading={deleting}
        />
      )}
    </View>
  );
}

/** A 44pt outlined icon button for one way of attaching a receipt (mobile's AttachButton). */
function AttachButton({
  icon,
  onPress,
  disabled,
}: {
  icon: string;
  onPress: () => void;
  disabled: boolean;
}) {
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onPress();
    };
    return recognizer;
  }, []);
  return (
    <View
      isUserInteractionEnabled={!disabled}
      layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1 }}
      style={{
        background: palette.groundHi,
        borderColor: palette.verdigrisDeep,
        cornerRadius: 12,
        opacity: disabled ? 0.5 : 1,
      }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={icon} size={20} color={palette.verdigrisLt} />
    </View>
  );
}

function ReceiptRow({
  receipt,
  busy,
  onOpen,
  onDownload,
  onDelete,
}: {
  receipt: ReceiptAttachmentInterface;
  busy: boolean;
  onOpen: () => void;
  onDownload: () => void;
  onDelete: () => void;
}) {
  const isImage = receipt.mime_type.startsWith("image/");
  return (
    <View>
      <View layout={{ flexDirection: "row", alignItems: "center", paddingVertical: 8 }}>
        <TapArea
          layout={{ flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 8 }}
          disabled={busy}
          onPress={onOpen}
        >
          <SilverIcon
            name={isImage ? "image" : "document-text"}
            size={18}
            color={palette.verdigrisLt}
          />
          <View layout={{ flex: 1 }}>
            <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1}>
              {receipt.file_name}
            </AppText>
            <AppText fontSize={12} lineHeight={16} color={palette.inkSoft}>
              {formatSize(receipt.size_bytes)}
            </AppText>
          </View>
        </TapArea>
        <IconAction icon="download-outline" color={palette.verdigrisLt} disabled={busy} onPress={onDownload} />
        <IconAction icon="trash-outline" color={palette.ember} disabled={false} onPress={onDelete} />
      </View>
      <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
    </View>
  );
}

/** A 44×44 icon-only action (download / delete): the mobile row's trailing buttons. */
function IconAction({
  icon,
  color,
  disabled,
  onPress,
}: {
  icon: string;
  color: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onPress();
    };
    return recognizer;
  }, []);
  return (
    <View
      isUserInteractionEnabled={!disabled}
      layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
      style={{ opacity: disabled ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={icon} size={18} color={color} />
    </View>
  );
}

/** Tappable row area (open receipt): TapGestureRecognizer on the row box. */
function TapArea({
  layout,
  disabled,
  onPress,
  children,
}: {
  layout: NonNullable<ViewProps["layout"]>;
  disabled: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onPress();
    };
    return recognizer;
  }, []);
  return (
    <View layout={layout} isUserInteractionEnabled={!disabled} gestureRecognizers={[tap]}>
      {children}
    </View>
  );
}

/** Inline preview under the list: image via ImageLoader, PDF via the native PdfViewer on a staged cache file. */
function ReceiptPreview({ receipt, onClose }: { receipt: ReceiptAttachmentInterface; onClose: () => void }) {
  const isImage = receipt.mime_type.startsWith("image/");
  const isPdf = receipt.mime_type === "application/pdf";
  const [pdfUri, setPdfUri] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const loader = useMemo(
    () =>
      isImage
        ? new ImageLoader(async () => {
            const full = await getReceiptData(receipt.id);
            if (!full) throw new Error("Receipt not found");
            const bytes = full.data;
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          })
        : null,
    [receipt.id, isImage],
  );

  useEffect(() => {
    setPdfUri(null);
    setPreviewError(null);
    if (!isPdf) return;
    let cancelled = false;
    (async () => {
      try {
        const full = await getReceiptData(receipt.id);
        if (cancelled || !full) return;
        const dir = new Directory(Paths.cache, "receipt-preview");
        await dir.create({ intermediates: true });
        const file = new File(dir, `receipt-${receipt.id}.pdf`);
        await file.write(full.data);
        if (!cancelled) setPdfUri(file.uri);
      } catch (err) {
        if (!cancelled) setPreviewError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [receipt.id, isPdf]);

  return (
    <View layout={{ marginTop: 12 }}>
      <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <AppText
          color={palette.ink}
          fontSize={14}
          lineHeight={20}
          fontWeight="semibold"
          numberOfLines={1}
          layout={{ flex: 1, marginRight: 8 }}
        >
          {receipt.file_name}
        </AppText>
        <TapLabel label="Close" color={palette.verdigrisLt} onPress={onClose} />
      </View>
      {loader ? (
        <Image
          image={loader}
          resizeMode="contain"
          recyclingKey={String(receipt.id)}
          layout={{ width: "100%", height: 240, marginTop: 8 }}
        />
      ) : isPdf ? (
        pdfUri ? (
          <View layout={{ marginTop: 8 }}>
            <PdfViewer uri={pdfUri} layout={{ height: 320 }} />
          </View>
        ) : previewError ? (
          <AppText {...errorText()}>{previewError}</AppText>
        ) : (
          <AppText {...hintText()}>Loading preview…</AppText>
        )
      ) : previewError ? (
        <AppText {...errorText()}>{previewError}</AppText>
      ) : (
        <AppText {...hintText()}>
          {`Preview unavailable for this file type (${formatSize(receipt.size_bytes)}).`}
        </AppText>
      )}
    </View>
  );
}

/** Small text action (the preview's Close): TapGestureRecognizer on the label box with a 44pt hit height. */
function TapLabel({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  return (
    <View layout={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 6 }} gestureRecognizers={[tap]}>
      <AppText color={color} fontSize={14} lineHeight={20} fontWeight="semibold">
        {label}
      </AppText>
    </View>
  );
}