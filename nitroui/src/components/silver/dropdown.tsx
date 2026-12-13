import { useEffect, useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, Text, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { fontSansRegular, fontSansSemiBold } from "../../theme/fonts";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText } from "./field-styles";
import { SilverIcon } from "./silver-icon";

export type DropdownOption<T extends string | null> = { value: T; label: string };

type Props<T extends string | null> = {
  label: string;
  value: T;
  options: DropdownOption<T>[];
  onChange: (value: T) => void;
  /** Shown when no option matches the value. */
  placeholder?: string;
  /** Tight form: the label moves inside the field and the bottom margin goes. */
  compact?: boolean;
  /** Changing this closes the list (e.g. when the parent modal reopens). */
  resetKey?: unknown;
  /** Dimmed to 45% opacity and inert: the field cannot open or change value. */
  disabled?: boolean;
};

/**
 * Inline dropdown: a field that expands a list of options beneath it.
 *
 * Port note: TouchableOpacity rows become tap-recognizer Views (no pressed
 * opacity; selection haptic kept). accessibilityRole/Label/State from mobile
 * have no renderer props and are dropped. Per-option border-t hairlines: the
 * renderer has no per-edge border widths, so rows after the first draw a 1px
 * divider View instead. `disabled` (no mobile equivalent) dims the field to
 * 45% opacity, ends its interaction and suppresses the tap/open state.
 */
export function Dropdown<T extends string | null>({ label, value, options, onChange, placeholder, compact, resetKey, disabled }: Props<T>) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [resetKey]);

  const current = options.find((o) => o.value === value);
  const isOpen = open && !disabled;

  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  const fieldTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (disabledRef.current) return;
      haptic.select();
      setOpen((o) => !o);
    };
    return recognizer;
  }, []);

  return (
    <View layout={compact ? undefined : { marginBottom: 16 }}>
      {!compact && <Text {...fieldLabelText()}>{label}</Text>}
      <View
        isUserInteractionEnabled={!disabled}
        layout={{ ...fieldBoxLayout(), justifyContent: "space-between" }}
        style={{ ...fieldBoxStyle(), opacity: disabled ? 0.45 : 1 }}
        gestureRecognizers={[fieldTap]}
      >
        {compact && (
          <Text font={fontSansRegular} fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginRight: 8 }}>
            {label}
          </Text>
        )}
        <Text
          font={fontSansRegular}
          fontSize={16}
          lineHeight={22}
          color={current || !compact ? palette.ink : palette.inkFaint}
          numberOfLines={1}
          layout={{ flex: 1 }}
        >
          {current?.label ?? placeholder ?? ""}
        </Text>
        <SilverIcon name={isOpen ? "chevron-up" : "chevron-down"} size={18} color={palette.inkFaint} />
      </View>
      {isOpen && (
        <View layout={{ marginTop: 8, borderWidth: 1, overflow: "hidden" }} style={{ borderColor: palette.verdigrisDeep, background: palette.groundHi, cornerRadius: 16 }}>
          {options.map((o, i) => (
            <OptionRow
              key={o.value ?? "__none"}
              label={o.label}
              selected={o.value === value}
              divider={i > 0}
              onSelect={() => {
                haptic.select();
                onChange(o.value);
                setOpen(false);
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

function OptionRow({ label, selected, divider, onSelect }: { label: string; selected: boolean; divider: boolean; onSelect: () => void }) {
  const latest = useRef(onSelect);
  latest.current = onSelect;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  return (
    <>
      {divider && <View layout={{ height: 1, marginHorizontal: 16 }} style={{ background: palette.verdigrisDeep }} />}
      <View
        layout={{ minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 }}
        style={{ background: selected ? palette.verdigrisDeep : "transparent" }}
        gestureRecognizers={[tap]}
      >
        <Text
          font={selected ? fontSansSemiBold : fontSansRegular}
          fontSize={15}
          lineHeight={20}
          color={selected ? palette.inkBright : palette.ink}
          layout={{ flex: 1 }}
        >
          {label}
        </Text>
        {selected && <SilverIcon name="checkmark" size={18} color={palette.inkFaint} />}
      </View>
    </>
  );
}
