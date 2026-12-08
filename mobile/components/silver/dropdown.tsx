import { boxClass, labelClass } from "@/components/silver/field-styles";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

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
};

/** Inline dropdown: a field that expands a list of options beneath it. */
export function Dropdown<T extends string | null>({ label, value, options, onChange, placeholder, compact, resetKey }: Props<T>) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [resetKey]);

  const current = options.find((o) => o.value === value);

  return (
    <View className={compact ? "" : "mb-4"}>
      {!compact && <Text className={labelClass}>{label}</Text>}
      <TouchableOpacity activeOpacity={PRESSED_OPACITY}
        onPress={() => { haptic.select(); setOpen((o) => !o); }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? ""}`}
        accessibilityState={{ expanded: open }}
        className={`${boxClass} justify-between`}
      >
        {compact && <Text className="mr-2 font-sans text-[14px] leading-5 text-ink-soft">{label}</Text>}
        <Text
          className={`flex-1 font-sans text-[16px] leading-[22px] ${current || !compact ? "text-ink" : "text-ink-faint"}`}
          numberOfLines={1}
        >
          {current?.label ?? placeholder ?? ""}
        </Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={palette.inkFaint} />
      </TouchableOpacity>
      {open && (
        <View className="mt-2 overflow-hidden rounded-2xl border border-verdigris-deep bg-ground-hi">
          {options.map((o, i) => {
            const selected = o.value === value;
            return (
              <TouchableOpacity activeOpacity={PRESSED_OPACITY}
                key={o.value ?? "__none"}
                onPress={() => { haptic.select(); onChange(o.value); setOpen(false); }}
                accessibilityRole="button"
                accessibilityLabel={o.label}
                accessibilityState={{ selected }}
                className={`min-h-[48px] flex-row items-center justify-between px-4 ${
                  i > 0 ? "border-t border-verdigris-deep" : ""
                } ${selected ? "bg-verdigris-deep" : ""}`}
              >
                <Text
                  className={`flex-1 ${selected ? "font-sans-semibold text-[15px] text-ink-bright" : "font-sans text-[15px] text-ink"}`}
                >
                  {o.label}
                </Text>
                {selected && <Ionicons name="checkmark" size={18} color={palette.inkFaint} />}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
}
