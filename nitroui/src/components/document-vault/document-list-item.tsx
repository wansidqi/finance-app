import { memo, useMemo, useRef } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { formatSize } from "../../constants/format";
import { palette } from "../../constants/palette";
import type { VaultDocumentInterface } from "../../interface/document-vault";
import { AppText } from "../silver/app-text";
import { Seal } from "../silver/seal";

// Port of the DocumentListItem row in mobile/components/document-vault/
// index.tsx: top-hairline row, px-[18px] py-3.5, name, type · size line with
// the expiry seal (≤30 days out) or plain expiry text, optional note, and
// the Preview / Download / Edit / Delete action row (min-h-[44px] each,
// Delete pushed right in ember). Animations (Reanimated layout/fade) have
// no renderer equivalent and are dropped. The renderer has no per-edge
// borders, so the top hairline is a 1px divider View; Delete's ml-auto is a
// flex spacer with the same geometry.

function daysUntil(dateIso: string): number {
  const ms = new Date(dateIso).getTime() - Date.now();
  return Math.ceil(ms / (1000 * 60 * 60 * 24));
}

function typeLabel(mime: string): string {
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("image/")) return "Image";
  if (mime === "text/html" || mime === "application/xhtml+xml") return "Web page";
  return "File";
}

type Props = {
  doc: VaultDocumentInterface;
  isBusy: boolean;
  onPreview: (doc: VaultDocumentInterface) => void;
  onDownload: (doc: VaultDocumentInterface) => void;
  onEdit: (doc: VaultDocumentInterface) => void;
  onDelete: (doc: VaultDocumentInterface) => void;
};

export const DocumentListItem = memo(function DocumentListItem({
  doc,
  isBusy,
  onPreview,
  onDownload,
  onEdit,
  onDelete,
}: Props) {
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

  return (
    <View>
      <View layout={{ height: 1, width: "100%" }} style={{ background: palette.hairlineSoft }} />
      <View layout={{ paddingHorizontal: 18, paddingVertical: 14 }}>
        <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {doc.name}
        </AppText>
        <View layout={{ marginTop: 4, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
            {`${typeLabel(doc.mime_type)} · ${formatSize(doc.size_bytes)}`}
          </AppText>
          {expiryLabel && isExpiringSoon ? (
            <Seal label={expiryLabel} delay={0} />
          ) : expiryLabel ? (
            <AppText
              color={isExpired ? palette.ember : palette.verdigrisLt}
              fontSize={14}
              lineHeight={20}
              numberOfLines={1}
              iosRenderer="core-text"
            >
              {expiryLabel}
            </AppText>
          ) : null}
        </View>
        {!!doc.note ? (
          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }} numberOfLines={2}>
            {doc.note}
          </AppText>
        ) : null}

        <View layout={{ marginTop: 4, flexDirection: "row", alignItems: "center", gap: 20 }}>
          <RowAction label="Preview" color={palette.verdigrisLt} disabled={isBusy} onPress={() => onPreview(doc)} />
          <RowAction label="Download" color={palette.verdigrisLt} disabled={isBusy} onPress={() => onDownload(doc)} />
          <RowAction label="Edit" color={palette.verdigrisLt} disabled={isBusy} onPress={() => onEdit(doc)} />
          <View layout={{ flex: 1 }} />
          <RowAction label="Delete" color={palette.ember} disabled={isBusy} onPress={() => onDelete(doc)} />
        </View>
      </View>
    </View>
  );
});

// min-h-[44px] text action (mobile TouchableOpacity + semibold 14/20 label).
function RowAction({
  label,
  color,
  disabled,
  onPress,
}: {
  label: string;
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
      layout={{ minHeight: 44, justifyContent: "center" }}
      style={{ opacity: disabled ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <AppText color={color} fontWeight="semibold" fontSize={14} lineHeight={20} numberOfLines={1} iosRenderer="core-text">
        {label}
      </AppText>
    </View>
  );
}
