import { AllocationDetailSheet } from "@/components/asset/allocation-detail-sheet";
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
import { Ionicons } from "@expo/vector-icons";
import { useRef, useState } from "react";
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
  const [detail, setDetail] = useState<AssetAllocation | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Let the detail sheet finish closing before the next sheet or dialog opens.
  const after = (fn: () => void) => {
    setDetail(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(fn, 250);
  };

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
    <View className="mb-9">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        title="Delete allocation"
        description={`Remove "${toDelete ? nameOf(toDelete) : ""}" from this account? This cannot be undone.`}
        visible={!!toDelete}
        onCancel={() => setToDelete(null)}
        onConfirm={confirmDelete}
        isLoading={isDeleting}
      />
      <AllocationDetailSheet
        allocation={detail}
        accountName={asset.name}
        onClose={() => setDetail(null)}
        onEdit={(a) => after(() => openEdit(a))}
        onDelete={(a) => after(() => setToDelete(a))}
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
            const gain = a.cost_basis !== null && a.cost_basis > 0 ? a.amount - a.cost_basis : null;
            const unitPrice = a.quantity && a.quantity > 0 && a.category !== "CASH" ? a.amount / a.quantity : null;
            return (
              <TouchableOpacity
                key={a.id}
                onPress={() => {
                  haptic.select();
                  setDetail(a);
                }}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`${nameOf(a)}, ${formatRM(a.amount, { decimals: true })}. Details`}
                className="min-h-[56px] flex-row items-center gap-3 py-2.5"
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
                  {(qty || unitPrice !== null || gain !== null) && (
                    <Text className="mt-1 font-sans text-[12px] leading-4 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                      {[
                        qty,
                        unitPrice !== null ? `${formatRM(unitPrice, { decimals: true })} each` : null,
                        gain !== null
                          ? `${gain >= 0 ? "+" : "−"}${formatRM(Math.abs(gain), { decimals: true })}${
                              profit !== null ? ` (${profit >= 0 ? "+" : "−"}${Math.abs(profit).toFixed(1)}%)` : ""
                            }`
                          : null,
                      ]
                        .filter(Boolean)
                        .join("  ·  ")}
                    </Text>
                  )}
                </View>
                <Text
                  className={`font-sans-semibold text-[14px] leading-5 ${mine ? "text-ink" : "text-ink-soft"}`}
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {formatRM(a.amount, { decimals: true })}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={palette.inkSoft} />
              </TouchableOpacity>
            );
          })
        )}
      </Plate>
    </View>
  );
}
