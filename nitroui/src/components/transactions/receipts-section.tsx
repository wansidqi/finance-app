import { useEffect, useMemo, useRef, useState } from "react";
import { Image, TapGestureRecognizer, Text, View } from "nitro-ui-renderer";
import { ImageLoader } from "nitro-ui-renderer/hybrids";
import { launchCameraAsync, launchImageLibraryAsync } from "nitro-ui-image-picker";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { ReceiptAttachmentInterface } from "../../interface/receipt";
import {
  addReceipt,
  deleteReceipt,
  getReceiptData,
  getReceiptsByTransaction,
} from "../../local/receipt-service";
import { getDocumentAsync } from "../../platform/document-picker";
import { Directory, File, Paths } from "../../platform/file-system";
import { PdfViewer } from "../../platform/pdf-viewer";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { fieldLabelText, hintText } from "../silver/field-styles";
import { SilverButton } from "../silver/silver-button";

/**
 * Receipts area of the transaction sheet, ported from
 * mobile/components/transactions/receipts-section.tsx.
 *
 * Port notes vs mobile:
 * - Attach sources: photo library + camera via nitro-ui-image-picker
 *   (`launchImageLibraryAsync` / `launchCameraAsync`, quality 0.7 like
 *   mobile) and PDF/image files via the app-documentpicker wrapper
 *   (`getDocumentAsync`), matching mobile's three attach buttons. There is
 *   no download/share button: nitro-ui-share exists but mobile's share-out
 *   is not part of the sheet flow, so viewing in-sheet replaces it.
 * - View: tapping "View" opens an inline preview under the list. Images
 *   render through a renderer `ImageLoader` fed the receipt's bytes
 *   (`getReceiptData`) as an ArrayBuffer — the loader decodes lazily at the
 *   view's size, so no cache file is needed. PDFs are staged to a cache
 *   file and rendered with the native `PdfViewer`, the same trick
 *   VaultScreen uses for vault PDFs. Other types show a size note only.
 * - Delete confirmation: when the parent passes `onDeleteRequest` (the
 *   transaction sheet does), it owns the ConfirmDeleteModal as a sibling
 *   AFTER SheetHost so the overlay paints above the sheet scrim, and bumps
 *   `reloadKey` after deleting. Standalone use falls back to an internal
 *   ConfirmDeleteModal.
 * - Attach errors are non-fatal: they render inline and never touch the
 *   surrounding save flow.
 */

type Props = {
  /** Null while a new transaction hasn't been saved yet — attaching in that
   *  state calls onRequireTransactionId to create it on the fly (the mobile
   *  draft flow; see ensureDraftTransaction in transaction-sheet.tsx). */
  transactionId: number | null;
  onRequireTransactionId?: () => Promise<number>;
  /** Parent-owned delete confirmation (see header note). */
  onDeleteRequest?: (receipt: ReceiptAttachmentInterface) => void;
  /** Bump to reload the list (e.g. after the parent deletes a receipt). */
  reloadKey?: number;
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

export function ReceiptsSection({ transactionId, onRequireTransactionId, onDeleteRequest, reloadKey }: Props) {
  const [receipts, setReceipts] = useState<ReceiptAttachmentInterface[]>([]);
  const [loading, setLoading] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<ReceiptAttachmentInterface | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setViewing(null);
    setAttachError(null);
    if (transactionId == null) {
      setReceipts([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    getReceiptsByTransaction(transactionId)
      .then((rows) => {
        if (!cancelled) setReceipts(rows);
      })
      .catch((err) => {
        if (!cancelled) setAttachError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [transactionId, reloadKey]);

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
      const bytes = await new File(asset.uri).bytes();
      await addReceipt({
        transaction_id: id,
        file_name: asset.fileName,
        mime_type: asset.mimeType,
        bytes,
      });
    }
    const rows = await getReceiptsByTransaction(id);
    setReceipts(rows);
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
        setReceipts((rows) => rows.filter((r) => r.id !== deletingId));
        if (viewing?.id === deletingId) setViewing(null);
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

  const statusText = attaching
    ? "Attaching…"
    : loading
      ? "Loading…"
      : receipts.length === 0
        ? "None attached"
        : `${receipts.length} attached`;

  return (
    <View>
      <Text {...fieldLabelText()}>Receipts</Text>
      <Text color={palette.inkSoft} fontSize={13} lineHeight={18}>
        {statusText}
      </Text>

      <View layout={{ gap: 8, marginTop: 12 }}>
        <SilverButton
          label="Attach photo"
          variant="secondary"
          full
          disabled={attaching}
          loading={attaching}
          accessibilityLabel="Choose photo"
          onPress={handleChoosePhoto}
        />
        <SilverButton
          label="Take photo"
          variant="secondary"
          full
          disabled={attaching}
          accessibilityLabel="Take photo with camera"
          onPress={handleTakePhoto}
        />
        <SilverButton
          label="Attach file"
          variant="secondary"
          full
          disabled={attaching}
          accessibilityLabel="Choose file"
          onPress={handleChooseDocument}
        />
      </View>

      {attachError ? (
        <Text color={palette.ember} fontSize={13} lineHeight={18} layout={{ marginTop: 8 }}>
          {attachError}
        </Text>
      ) : null}

      {receipts.length > 0 ? (
        <View layout={{ marginTop: 8 }}>
          {receipts.map((receipt) => (
            <ReceiptRow
              key={receipt.id}
              receipt={receipt}
              onView={() => setViewing(receipt)}
              onDelete={() => requestDelete(receipt)}
            />
          ))}
        </View>
      ) : null}

      {viewing ? <ReceiptPreview receipt={viewing} onClose={() => setViewing(null)} /> : null}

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

function ReceiptRow({
  receipt,
  onView,
  onDelete,
}: {
  receipt: ReceiptAttachmentInterface;
  onView: () => void;
  onDelete: () => void;
}) {
  const isImage = receipt.mime_type.startsWith("image/");
  // Lazy bytes-backed thumbnail: ImageLoader decodes at the view size when
  // the row becomes visible (see header note). Non-images get a placeholder.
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

  return (
    <View
      layout={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, gap: 10 }}
    >
      <View
        layout={{ width: 44, height: 44, overflow: "hidden", alignItems: "center", justifyContent: "center" }}
        style={{ background: palette.verdigrisDeep, cornerRadius: 8 }}
      >
        {loader ? (
          <Image image={loader} resizeMode="cover" recyclingKey={String(receipt.id)} layout={{ width: 44, height: 44 }} />
        ) : (
          <Text color={palette.inkBright} fontSize={11} lineHeight={14} fontWeight="bold">
            {receipt.mime_type === "application/pdf" ? "PDF" : "File"}
          </Text>
        )}
      </View>
      <View layout={{ flex: 1 }}>
        <Text color={palette.ink} fontSize={14} lineHeight={20} fontWeight="semibold" numberOfLines={1}>
          {receipt.file_name}
        </Text>
        <Text color={palette.inkSoft} fontSize={12} lineHeight={16}>
          {formatSize(receipt.size_bytes)}
        </Text>
      </View>
      <TapLabel label="View" color={palette.verdigrisLt} onPress={onView} />
      <TapLabel label="Delete" color={palette.ember} onPress={onDelete} />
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
        <Text color={palette.ink} fontSize={14} lineHeight={20} fontWeight="semibold" numberOfLines={1} layout={{ flex: 1, marginRight: 8 }}>
          {receipt.file_name}
        </Text>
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
        ) : (
          <Text {...hintText()}>{previewError ?? "Loading preview…"}</Text>
        )
      ) : (
        <Text {...hintText()}>
          {previewError ?? `Preview unavailable for this file type (${formatSize(receipt.size_bytes)}).`}
        </Text>
      )}
    </View>
  );
}

/** Small text action (View/Delete/Close): TapGestureRecognizer on the label box, matching the sheet's Chip pattern. */
function TapLabel({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      haptic.select();
      latest.current();
    };
    return recognizer;
  }, []);
  return (
    <View layout={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 6 }} gestureRecognizers={[tap]}>
      <Text color={color} fontSize={14} lineHeight={20} fontWeight="semibold">
        {label}
      </Text>
    </View>
  );
}
