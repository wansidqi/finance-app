import { AddAssetModal } from "@/components/asset/add-asset";
import { AddDebtModal } from "@/components/liability/add-liability";
import { AddTransactionModal } from "@/components/transactions/add-transaction-modal";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";

type Mode = "transaction" | "asset" | "commitment";

const MODES: { value: Mode; label: string }[] = [
  { value: "transaction", label: "Transaction" },
  { value: "asset", label: "Asset" },
  { value: "commitment", label: "Commitment" },
];

/**
 * The centre "+" popup. Opens on Transaction; the strip under the title
 * switches to the asset or commitment form. Each form is the app's existing
 * add sheet — only one is open at a time.
 */
export function QuickAdd({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("transaction");

  // Always start on Transaction when reopened.
  useEffect(() => {
    if (visible) setMode("transaction");
  }, [visible]);

  const switcher = (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: "row",
        padding: 3,
        borderRadius: 14,
        backgroundColor: palette.ground,
        borderWidth: 1,
        borderColor: palette.hairlineSoft,
      }}
    >
      {MODES.map((m) => {
        const selected = mode === m.value;
        return (
          <Pressable
            key={m.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => {
              if (selected) return;
              haptic.select();
              setMode(m.value);
            }}
            style={{
              flex: 1,
              minHeight: 40,
              alignItems: "center",
              justifyContent: "center",
              borderRadius: 11,
              backgroundColor: selected ? palette.verdigrisDeep : "transparent",
            }}
          >
            <Text
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
              style={{
                fontSize: 13,
                fontWeight: selected ? "600" : "400",
                color: selected ? palette.inkBright : palette.inkSoft,
              }}
            >
              {m.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <>
      <AddTransactionModal visible={visible && mode === "transaction"} onClose={onClose} switcher={switcher} />
      <AddAssetModal visible={visible && mode === "asset"} onClose={onClose} switcher={switcher} />
      <AddDebtModal
        visible={visible && mode === "commitment"}
        onClose={onClose}
        switcher={switcher}
        initialCategory="Commitment"
      />
    </>
  );
}
