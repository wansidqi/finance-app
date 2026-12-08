import { AllocationSheet } from "@/components/asset/allocation-sheet";
import { canMoveMoney, MoveMoneySheet } from "@/components/asset/move-money-sheet";
import { canTakeDifference, SetTotalSheet } from "@/components/asset/set-total-sheet";
import { Ionicons } from "@expo/vector-icons";
import { CATEGORY_LABEL } from "@/components/asset/add-asset";
import { IconButton } from "@/components/silver/icon-button";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { haptic } from "@/constants/motion";
import { categoryColor, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetAllocation } from "@/interface/asset";
import { useEffect, useRef, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";

type FlowProps = {
  visible: boolean;
  onClose: () => void;
  asset: { id: number; name: string };
  allocations: AssetAllocation[];
};

type Stage = "none" | "pick" | "edit" | "total" | "move";

/**
 * Edit an account's amount. With one allocation it opens that allocation's edit
 * sheet directly; with several it first asks which one, because the account
 * total is a sum and not a single value that can be edited. Controlled: the
 * caller sets `visible` and is told through `onClose` when the flow ends.
 */
export function EditAmountFlow({ visible, onClose, asset, allocations }: FlowProps) {
  const { formatRM } = useFormatRM();
  const [stage, setStage] = useState<Stage>("none");
  const [editing, setEditing] = useState<AssetAllocation | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) {
      setStage("none");
      return;
    }
    if (allocations.length === 1) {
      setEditing(allocations[0]);
      setStage("edit");
    } else if (allocations.length > 1) {
      setStage("pick");
    } else {
      onClose();
    }
    // Decide the first step only when the flow opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const end = () => {
    setStage("none");
    onClose();
  };

  // Let the picker finish closing before the next sheet opens (two modals back to back).
  const goTo = (next: Stage, a?: AssetAllocation) => {
    haptic.select();
    setStage("none");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (a) setEditing(a);
      setStage(next);
    }, 250);
  };
  const pick = (a: AssetAllocation) => goTo("edit", a);
  const canSetTotal = allocations.some(canTakeDifference);
  const canMove = canMoveMoney(allocations);

  return (
    <>
      <SheetHost visible={stage === "pick"} onClose={end}>
        <Sheet title="Edit which amount?" subtitle={`In ${asset.name}`} onClose={end}>
          <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
            {canSetTotal && (
              <TouchableOpacity
                onPress={() => goTo("total")}
                accessibilityRole="button"
                accessibilityLabel="Set account total"
                accessibilityHint="Type the new total; the difference goes to the line you choose"
                className="min-h-[56px] flex-row items-center gap-3 py-2"
                style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
              >
                <Ionicons name="calculator-outline" size={20} color={palette.verdigrisLt} />
                <View className="flex-1">
                  <Text className="font-sans-semibold text-[15px] leading-5 text-verdigris-lt">Set the account total</Text>
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft">
                    Type the new total; the difference goes to one line
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={palette.verdigrisLt} />
              </TouchableOpacity>
            )}
            {canMove && (
              <TouchableOpacity
                onPress={() => goTo("move")}
                accessibilityRole="button"
                accessibilityLabel="Move money between lines"
                accessibilityHint="Moves an amount from one line to another; the total stays the same"
                className="min-h-[56px] flex-row items-center gap-3 py-2"
                style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
              >
                <Ionicons name="swap-horizontal-outline" size={20} color={palette.verdigrisLt} />
                <View className="flex-1">
                  <Text className="font-sans-semibold text-[15px] leading-5 text-verdigris-lt">Move money between lines</Text>
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft">
                    The total stays the same; not counted as spending
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={16} color={palette.verdigrisLt} />
              </TouchableOpacity>
            )}
            {allocations.map((a, i) => {
              const title = a.label?.trim() || asset.name;
              return (
                <TouchableOpacity
                  key={a.id}
                  onPress={() => pick(a)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${title}`}
                  className="min-h-[56px] flex-row items-center gap-3 py-2"
                  style={i > 0 ? { borderTopWidth: 1, borderTopColor: palette.hairlineSoft } : undefined}
                >
                  <View className="flex-1">
                    <Text className="font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
                      {title}
                    </Text>
                    <View className="mt-0.5 flex-row items-center gap-1.5">
                      <View className="h-2 w-2 rounded-full" style={{ backgroundColor: categoryColor(a.category) }} />
                      <Text className="font-sans text-[12px] leading-4 text-ink-soft">
                        {CATEGORY_LABEL[a.category]}
                        {!a.is_mine ? "  ·  Not counted in total" : ""}
                      </Text>
                    </View>
                  </View>
                  <Text
                    className={`font-sans-semibold text-[15px] leading-5 ${a.is_mine ? "text-ink" : "text-ink-soft"}`}
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {formatRM(a.amount, { decimals: true })}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </Sheet>
      </SheetHost>

      <SetTotalSheet visible={stage === "total"} onClose={end} asset={asset} allocations={allocations} />
      <MoveMoneySheet visible={stage === "move"} onClose={end} asset={asset} allocations={allocations} />

      <AllocationSheet visible={stage === "edit"} onClose={end} asset={asset} allocation={editing} />
    </>
  );
}

/** Pencil icon button that runs the edit flow (used on the account detail screen). */
export function EditAmountButton({
  asset,
  allocations,
}: {
  asset: { id: number; name: string };
  allocations: AssetAllocation[];
}) {
  const [open, setOpen] = useState(false);
  if (allocations.length === 0) return null;
  return (
    <>
      <IconButton icon="pencil-outline" label="Edit amount" onPress={() => setOpen(true)} />
      <EditAmountFlow visible={open} onClose={() => setOpen(false)} asset={asset} allocations={allocations} />
    </>
  );
}
