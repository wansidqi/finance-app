import { createContext, useContext, useMemo, useRef, type ReactNode } from "react";
import { TapGestureRecognizer, View } from "nitro-ui-renderer";
import { AppText } from "../silver/app-text";
import { IconButton } from "../silver/icon-button";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverIcon } from "../silver/silver-icon";
import { palette } from "../../constants/palette";

// TEMPORARY dev-only: a header wrench button opening a sheet with every dev
// tool. Renders nothing in release builds. Port of mobile's dev-tools.tsx,
// split in two for NitroUI: SheetHost is an absolute-fill overlay of its
// nearest parent, so the sheet must mount at the screen root (like every
// other sheet here) while the button sits in the header row — on mobile a
// native Modal made the single-component version work from either place.

const DevToolsContext = createContext<() => void>(() => {});

/** Close the dev-tools sheet from inside a tool row. */
export function useDevToolsClose(): () => void {
  return useContext(DevToolsContext);
}

/** Header wrench button. Pair with <DevToolsSheet> mounted at the screen root. */
export function DevToolsButton({ onPress }: { onPress: () => void }) {
  if (!__DEV__) return null;
  return <IconButton icon="construct-outline" label="Dev tools" onPress={onPress} />;
}

/** The dev-tools sheet. Mount at the screen root, beside the screen's other sheets. */
export function DevToolsSheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!__DEV__) return null;
  return (
    <SheetHost visible={visible} onClose={onClose}>
      <Sheet title="Dev tools" subtitle="Only in development builds" onClose={onClose}>
        <DevToolsContext.Provider value={onClose}>{children}</DevToolsContext.Provider>
      </Sheet>
    </SheetHost>
  );
}

/** Delay so a following dialog is not raised while the sheet is dismissing. */
const CLOSE_SETTLE_MS = 350;

type RowProps = {
  icon: string;
  label: string;
  description?: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
  /** Keep the popup open after pressing (default: it closes, then runs the action). */
  keepOpen?: boolean;
};

/** One tool in the popup. Pressing closes the popup first, so dialogs and previews show on the screen behind it. */
export function DevToolRow({ icon, label, description, onPress, disabled, destructive, keepOpen }: RowProps) {
  const close = useContext(DevToolsContext);
  const latest = useRef({ onPress, disabled, keepOpen });
  latest.current = { onPress, disabled, keepOpen };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      const { onPress: cb, disabled: d, keepOpen: ko } = latest.current;
      if (d) return;
      if (ko) {
        cb();
        return;
      }
      close();
      setTimeout(cb, CLOSE_SETTLE_MS);
    };
    return recognizer;
  }, [close]);
  return (
    <>
      <View
        isUserInteractionEnabled={!disabled}
        layout={{ minHeight: 56, flexDirection: "row", alignItems: "center", paddingVertical: 8 }}
        style={{ opacity: disabled ? 0.4 : 1 }}
        gestureRecognizers={[tap]}
      >
        <View
          layout={{ width: 36, height: 36, marginRight: 12, alignItems: "center", justifyContent: "center", borderWidth: 1 }}
          style={{ background: palette.plate, borderColor: palette.hairline, cornerRadius: 18 }}
        >
          <SilverIcon name={icon} size={18} color={destructive ? palette.ember : palette.ink} />
        </View>
        <View layout={{ flex: 1 }}>
          <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
            {label}
          </AppText>
          {description ? (
            <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={2}>
              {description}
            </AppText>
          ) : null}
        </View>
      </View>
      <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
    </>
  );
}
