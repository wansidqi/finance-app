import { useMemo, useRef } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { AppText } from "../silver/app-text";

// Existing-folder suggestion chips, shared by AddDocumentSheet and
// EditDocumentSheet. Port of the inline chip row in mobile's
// add-document-modal.tsx / edit-document-modal.tsx: flex-row flex-wrap gap-2
// mt-2, each chip min-h-[44px] px-4 rounded-full border (selected:
// bg-verdigris-deep + border-gold + ink-bright text; otherwise
// border-verdigris-deep + ink text), regular 14/20 label. Tapping re-selects
// (mobile parity: no toggle-off).

type Props = {
  folders: string[];
  selected: string;
  disabled?: boolean;
  onSelect: (folder: string) => void;
};

export function FolderChips({ folders, selected, disabled = false, onSelect }: Props) {
  if (folders.length === 0) return null;
  return (
    <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
      {folders.map((f) => (
        <FolderChip
          key={f}
          label={f}
          selected={selected === f}
          disabled={disabled}
          onSelect={() => onSelect(f)}
        />
      ))}
    </View>
  );
}

// Latest-ref TapGestureRecognizer, the pattern IconButton/SilverButton use
// for tappable Views in the renderer.
function FolderChip({
  label,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const latest = useRef({ onSelect, disabled });
  latest.current = { onSelect, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      haptic.select();
      latest.current.onSelect();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: 16,
        borderWidth: 1,
      }}
      style={{
        background: selected ? palette.verdigrisDeep : "transparent",
        borderColor: selected ? palette.gold : palette.verdigrisDeep,
        cornerRadius: 999,
        opacity: disabled ? 0.5 : 1,
      }}
      gestureRecognizers={[tap]}
    >
      <AppText color={selected ? palette.inkBright : palette.ink} fontSize={14} lineHeight={20} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}
