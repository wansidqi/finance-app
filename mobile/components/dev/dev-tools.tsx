// TEMPORARY dev-only: one header button that opens a sheet holding every dev tool. Renders nothing in release builds.
import { IconButton } from "@/components/silver/icon-button";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { createContext, ReactNode, useContext, useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

const DevToolsContext = createContext<() => void>(() => {});

/** Delay so a native Alert is not raised while the sheet's Modal is still dismissing (iOS drops it). */
const CLOSE_SETTLE_MS = 350;

/** The header button plus its popup. Put each dev tool inside as a `DevToolRow`. */
export function DevTools({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!__DEV__) return null;
  const close = () => setOpen(false);
  return (
    <>
      <IconButton icon="construct-outline" label="Dev tools" onPress={() => setOpen(true)} />
      <SheetHost visible={open} onClose={close}>
        <Sheet title="Dev tools" subtitle="Only in development builds" onClose={close}>
          <DevToolsContext.Provider value={close}>{children}</DevToolsContext.Provider>
        </Sheet>
      </SheetHost>
    </>
  );
}

type RowProps = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  description?: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
  /** Keep the popup open after pressing (default: it closes, then runs the action). */
  keepOpen?: boolean;
};

/** One tool in the popup. Pressing closes the popup first, so alerts and previews show on the screen behind it. */
export function DevToolRow({ icon, label, description, onPress, disabled, destructive, keepOpen }: RowProps) {
  const close = useContext(DevToolsContext);
  const press = () => {
    if (keepOpen) {
      onPress();
      return;
    }
    close();
    setTimeout(onPress, CLOSE_SETTLE_MS);
  };
  return (
    <TouchableOpacity
      onPress={press}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      className="min-h-[56px] flex-row items-center py-2"
      style={{ opacity: disabled ? 0.4 : 1, borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      <View className="mr-3 h-9 w-9 items-center justify-center rounded-full" style={{ backgroundColor: palette.plate, borderWidth: 1, borderColor: palette.hairline }}>
        <Ionicons name={icon} size={18} color={destructive ? palette.ember : palette.ink} />
      </View>
      <View className="flex-1">
        <Text className="font-sans-semibold text-[15px] leading-5 text-ink">{label}</Text>
        {description ? <Text className="font-sans text-[12px] leading-4 text-ink-soft">{description}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}
