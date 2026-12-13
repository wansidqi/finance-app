import { useMemo, useRef } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { AppText } from "../silver/app-text";
import { SilverIcon } from "../silver/silver-icon";

// The capture row and picked-file row from mobile's add/edit document
// sheets, shared by both: three equal flex-1 outline buttons (Camera /
// Photo / File, min-h-[44px], rounded-2xl verdigris-deep border, icon +
// semibold 15/20 label, gap 6 between them) and the selected-file plate
// (min-h-[52px] ground-hi box, 18px type icon, 15/22 file name, optional
// remove ×). Mobile's remove tap is a 22px icon with hitSlop 12; here the
// tap zone is a full 44x44 with the negative margin pulling the icon back
// to (near) mobile's optical position — invisible padding only.

export type PickedAsset = { uri: string; fileName: string; mimeType: string };

function useLatestTap(onPress: () => void, disabled: boolean) {
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  return useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onPress();
    };
    return recognizer;
  }, []);
}

/** One equal-width outline action (icon + label), ≥44 tall. Exported for the add sheet's Preview/Download pair. */
export function VaultOutlineButton({
  icon,
  iconSize = 18,
  label,
  onPress,
  disabled = false,
  flex = true,
}: {
  icon: string;
  iconSize?: number;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  flex?: boolean;
}) {
  const tap = useLatestTap(onPress, disabled);
  return (
    <View
      layout={{
        flex: flex ? 1 : undefined,
        minHeight: 44,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        borderWidth: 1,
        paddingHorizontal: 8,
      }}
      style={{
        borderColor: palette.verdigrisDeep,
        cornerRadius: 16,
        opacity: disabled ? 0.5 : 1,
      }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={icon} size={iconSize} color={palette.ink} />
      <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

export function CaptureButtons({
  onCamera,
  onPhoto,
  onFile,
  disabled = false,
}: {
  onCamera: () => void;
  onPhoto: () => void;
  onFile: () => void;
  disabled?: boolean;
}) {
  return (
    <View layout={{ flexDirection: "row", gap: 8 }}>
      <VaultOutlineButton icon="camera-outline" label="Camera" onPress={onCamera} disabled={disabled} />
      <VaultOutlineButton icon="image-outline" label="Photo" onPress={onPhoto} disabled={disabled} />
      <VaultOutlineButton icon="document-attach-outline" label="File" onPress={onFile} disabled={disabled} />
    </View>
  );
}

export function PickedFileRow({
  fileName,
  mimeType,
  onRemove,
  removeLabel,
  marginBottom = 0,
}: {
  fileName: string;
  mimeType: string;
  /** When set, a remove × is rendered at the row's end. */
  onRemove?: () => void;
  removeLabel?: string;
  marginBottom?: number;
}) {
  const tap = useLatestTap(onRemove ?? (() => {}), !onRemove);
  void removeLabel;
  return (
    <View
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 52,
        borderWidth: 1,
        paddingHorizontal: 16,
        marginBottom,
      }}
      style={{ background: palette.groundHi, borderColor: palette.verdigrisDeep, cornerRadius: 16 }}
    >
      <SilverIcon
        name={mimeType.startsWith("image/") ? "image-outline" : "document-text-outline"}
        size={18}
        color={palette.ink}
      />
      <AppText color={palette.ink} fontSize={15} lineHeight={22} numberOfLines={1} ellipsizeMode="tail" layout={{ flex: 1 }}>
        {fileName}
      </AppText>
      {onRemove ? (
        <View
          layout={{
            width: 44,
            height: 44,
            marginRight: -12,
            alignItems: "center",
            justifyContent: "center",
          }}
          gestureRecognizers={[tap]}
        >
          <SilverIcon name="close-circle" size={22} color={palette.inkSoft} />
        </View>
      ) : null}
    </View>
  );
}
