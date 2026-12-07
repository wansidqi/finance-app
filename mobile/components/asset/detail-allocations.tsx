import { AllocationSheet } from "@/components/asset/allocation-sheet";
import { CATEGORY_LABEL } from "@/components/asset/add-asset";
import { DefaultLineTag } from "@/components/asset/default-line";
import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { Plate } from "@/components/silver/plate";
import { haptic } from "@/constants/motion";
import { categoryColor, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { AssetAllocation } from "@/interface/asset";
import { useDeleteAllocation, useGetAllocations } from "@/services/asset";
import { useState } from "react";
import { Text, TouchableOpacity, View } from "react-native";

const chipBorder = { borderColor: palette.hairline };

function Tag({ children, dot }: { children: string; dot?: string }) {
  return (
    <View className="flex-row items-center gap-1 rounded-full border px-2 py-0.5" style={chipBorder}>
      {dot ? <View className="h-2 w-2 rounded-full" style={{ backgroundColor: dot }} /> : null}
      <Text className="font-sans text-[11px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
        {children}
      </Text>
    </View>
  );
}

export function DetailAllocations({ asset }: { asset: { id: number; name: string } }) {
  const { formatRM } = useFormatRM();
  const { data } = useGetAllocations(asset.id);
  const allocations: AssetAllocation[] = data ?? [];
  const deleteAllocation = useDeleteAllocation();
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<AssetAllocation | null>(null);
  const [toDelete, setToDelete] = useState<AssetAllocation | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const nameOf = (a: AssetAllocation) => a.label?.trim() || asset.name;

  const openAdd = () => {
    setEditing(null);
    setSheetOpen(true);
  };
  const openEdit = (a: AssetAllocation) => {
    setEditing(a);
    setSheetOpen(true);
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      setIsDeleting(true);
      await deleteAllocation.mutateAsync(toDelete.id);
      setToDelete(null);
      haptic.success();
    } catch (e: any) {
      haptic.error();
      showError({ message: e?.message ?? "Could not delete allocation" } as any);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <View className="mb-6">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        title="Delete allocation"
        description={`Remove "${toDelete ? nameOf(toDelete) : ""}" from this account? This cannot be undone.`}
        visible={!!toDelete}
        onCancel={() => setToDelete(null)}
        onConfirm={confirmDelete}
        isLoading={isDeleting}
      />
      <AllocationSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        asset={asset}
        allocation={editing}
      />

      <View className="mb-3 flex-row items-center justify-between">
        <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Allocations</Text>
        <TouchableOpacity
          onPress={openAdd}
          accessibilityRole="button"
          accessibilityLabel="Add allocation"
          className="min-h-[44px] justify-center"
        >
          <Text className="font-sans-semibold text-[14px] leading-5 text-verdigris-lt">Add</Text>
        </TouchableOpacity>
      </View>

      <Plate>
        {allocations.length === 0 ? (
          <Text className="py-1 font-sans text-[14px] leading-5 text-ink-soft">
            Add what is in this account: cash, tokens, gold, shares, or money held for someone else.
          </Text>
        ) : (
          allocations.map((a, i) => {
            const mine = a.is_mine;
            const profit =
              a.cost_basis !== null && a.cost_basis > 0 ? ((a.amount - a.cost_basis) / a.cost_basis) * 100 : null;
            const qty = a.quantity !== null && a.category !== "CASH" ?`${a.quantity}${a.unit ? ` ${a.unit}` : ""}` : null;
            return (
              <View
                key={a.id}
                className="flex-row items-center gap-3 py-2"
                style={i > 0 ? { borderTopWidth: 1, borderTopColor: palette.hairlineSoft } : undefined}
              >
                <View className="flex-1">
                  <Text className="font-sans-semibold text-[14px] leading-5 text-ink" numberOfLines={1}>
                    {nameOf(a)}
                  </Text>
                  <View className="mt-1 flex-row flex-wrap items-center gap-1.5">
                    {a.is_default && <DefaultLineTag />}
                    <Tag dot={categoryColor(a.category)}>{CATEGORY_LABEL[a.category]}</Tag>
                    {!mine && a.is_zakatable && <Tag>Not mine</Tag>}
                    {!a.is_zakatable && <Tag>Not zakatable</Tag>}
                  </View>
                  {(qty || profit !== null) && (
                    <Text className="mt-1 font-sans text-[12px] leading-4 text-ink-soft">
                      {qty}
                      {qty && profit !== null ? "  ·  " : ""}
                      {profit !== null ? `${profit >= 0 ? "+" : "−"}${Math.abs(profit).toFixed(1)}%` : ""}
                    </Text>
                  )}
                </View>
                <View className="items-end">
                  <Text
                    className={`font-sans-semibold text-[14px] leading-5 ${mine ? "text-ink" : "text-ink-soft"}`}
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {formatRM(a.amount, { decimals: true })}
                  </Text>
                  <TouchableOpacity
                    onPress={() => openEdit(a)}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit ${nameOf(a)}`}
                    hitSlop={{ top: 6, bottom: 2, left: 12, right: 0 }}
                  >
                    <Text className="font-sans-semibold text-[13px] leading-[18px] text-verdigris-lt">Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setToDelete(a)}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${nameOf(a)}`}
                    hitSlop={{ top: 2, bottom: 6, left: 12, right: 0 }}
                  >
                    <Text className="font-sans-semibold text-[13px] leading-[18px] text-ink-soft">Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })
        )}
      </Plate>
    </View>
  );
}
