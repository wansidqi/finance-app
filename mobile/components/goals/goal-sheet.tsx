import { calendarDateToIso, DateField, isoToCalendarDate } from "@/components/date-field";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { AmountField } from "@/components/silver/amount-field";
import { chipClass, chipTextClass, fieldClass, hintClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { GoalSourceInput, GoalSourceOption, GoalWithProgress } from "@/interface/goal";
import {
  useCompleteGoal,
  useCreateGoal,
  useGetGoalSourceOptions,
  useMoveGoal,
  useReopenGoal,
  useUpdateGoal,
} from "@/services/goal";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { GOAL_ICONS, goalGlyph } from "./goal-icons";

type Pick = { mode: "amount" | "rest"; amount: string };

type Props = {
  visible: boolean;
  onClose: () => void;
  goal?: GoalWithProgress | null;
  /** Position of `goal` among active goals (-1 when new or completed). */
  activeIndex: number;
  activeCount: number;
  onRequestDelete: (goal: GoalWithProgress) => void;
};

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const parseAmount = (s: string) => Number(s.replace(/,/g, ""));

export function GoalSheet({ visible, onClose, goal, activeIndex, activeCount, onRequestDelete }: Props) {
  const isEditing = !!goal;
  const isCompleted = goal?.status === "COMPLETED";
  const { formatRM } = useFormatRM();
  const { height } = useWindowDimensions();

  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string>(GOAL_ICONS[0].icon);
  const [target, setTarget] = useState("");
  const [date, setDate] = useState<Date | null>(null);
  const [note, setNote] = useState("");
  const [picks, setPicks] = useState<Map<number, Pick>>(new Map());

  const { data: options = [] } = useGetGoalSourceOptions(goal?.id, visible && !isCompleted);
  const { mutateAsync: createGoal, isPending: isCreating } = useCreateGoal();
  const { mutateAsync: updateGoal, isPending: isUpdating } = useUpdateGoal();
  const { mutateAsync: completeGoal, isPending: isCompleting } = useCompleteGoal();
  const { mutateAsync: reopenGoal, isPending: isReopening } = useReopenGoal();
  const { mutateAsync: moveGoal } = useMoveGoal();
  const { error, isVisible, hideError, showError } = useErrorModal();

  useEffect(() => {
    if (!visible) return;
    setName(goal?.name ?? "");
    setIcon(goalGlyph(goal?.icon));
    setTarget(goal ? toAmountText(goal.target_amount) : "");
    setDate(goal?.target_date ? isoToCalendarDate(goal.target_date) : null);
    setNote(goal?.note ?? "");
    setPicks(
      new Map(
        (goal?.sources ?? []).map((s) => [
          s.allocation_id,
          s.earmark_amount == null
            ? { mode: "rest", amount: "" }
            : { mode: "amount", amount: toAmountText(s.earmark_amount) },
        ]),
      ),
    );
  }, [visible, goal]);

  const targetNum = parseAmount(target);
  const reservedFixed = [...picks.values()]
    .filter((p) => p.mode === "amount")
    .reduce((s, p) => s + (parseAmount(p.amount) || 0), 0);

  const togglePick = (o: GoalSourceOption) => {
    haptic.select();
    setPicks((prev) => {
      const next = new Map(prev);
      if (next.has(o.allocation_id)) {
        next.delete(o.allocation_id);
      } else {
        // Default: whatever is still needed for the target, capped at what's unreserved here.
        const needed = Number.isFinite(targetNum) && targetNum > 0 ? Math.max(0, targetNum - reservedFixed) : o.free;
        const suggestion = Math.min(o.free, needed);
        next.set(o.allocation_id, { mode: "amount", amount: suggestion > 0 ? toAmountText(Math.round(suggestion * 100) / 100) : "" });
      }
      return next;
    });
  };

  const setPick = (id: number, patch: Partial<Pick>) =>
    setPicks((prev) => {
      const next = new Map(prev);
      next.set(id, { ...next.get(id)!, ...patch });
      return next;
    });

  const picksValid = [...picks.values()].every((p) => p.mode === "rest" || parseAmount(p.amount) > 0);
  const isComplete = !!name.trim() && Number.isFinite(targetNum) && targetNum > 0 && (isCompleted || picksValid);
  const isSaving = isCreating || isUpdating;

  const run = async (fn: () => Promise<unknown>, close = true) => {
    try {
      await fn();
      haptic.success();
      if (close) onClose();
    } catch (e: any) {
      haptic.error();
      showError({ message: e?.message ?? "Something went wrong" });
    }
  };

  const handleSave = () =>
    run(async () => {
      const sources: GoalSourceInput[] = [...picks.entries()].map(([allocation_id, p]) => ({
        allocation_id,
        earmark_amount: p.mode === "rest" ? null : parseAmount(p.amount),
      }));
      const fields = {
        name: name.trim(),
        icon,
        target_amount: targetNum,
        target_date: date ? calendarDateToIso(date) : null,
        note: note.trim() || null,
      };
      if (goal) await updateGoal({ id: goal.id, data: isCompleted ? fields : { ...fields, sources } });
      else await createGoal({ ...fields, sources });
    });

  // Group the allocations under their accounts.
  const byAccount = new Map<number, GoalSourceOption[]>();
  for (const o of options) byAccount.set(o.account_id, [...(byAccount.get(o.account_id) ?? []), o]);

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        title={isEditing ? "Edit goal" : "New goal"}
        subtitle={isCompleted ? "Completed goal" : "Reserve money for it from your accounts"}
        onClose={onClose}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 4 }}
          style={{ maxHeight: height * 0.7 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="mb-4">
            <Text className={labelClass}>Name</Text>
            <TextInput
              placeholder="e.g., Wedding fund, Emergency fund"
              value={name}
              onChangeText={setName}
              placeholderTextColor={palette.inkFaint}
              className={fieldClass + " py-3"}
            />
          </View>

          <View className="mb-4">
            <Text className={labelClass}>Icon</Text>
            <View className="flex-row flex-wrap gap-2">
              {GOAL_ICONS.map((g) => {
                const selected = icon === g.icon;
                return (
                  <TouchableOpacity
                    key={g.icon}
                    activeOpacity={PRESSED_OPACITY}
                    accessibilityRole="button"
                    accessibilityLabel={g.label}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      if (!selected) haptic.select();
                      setIcon(g.icon);
                    }}
                    className={`h-11 w-11 items-center justify-center rounded-xl border ${
                      selected ? "border-verdigris-lt bg-verdigris-deep" : "border-verdigris-deep"
                    }`}
                  >
                    <Ionicons name={g.icon} size={20} color={selected ? palette.inkBright : palette.ink} />
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View className="mb-4">
            <AmountField label="Target" value={target} onChangeText={setTarget} />
          </View>

          <View className="mb-4">
            <Text className={labelClass}>Target date (optional)</Text>
            <DateField value={date} onChange={setDate} accentColor={palette.verdigrisLt} />
            {date && (
              <TouchableOpacity onPress={() => setDate(null)} accessibilityRole="button" className="mt-1.5 self-start">
                <Text className="font-sans text-[13px] leading-[18px] text-ink underline">Clear date</Text>
              </TouchableOpacity>
            )}
          </View>

          {!isCompleted && (
            <View className="mb-4">
              <Text className={labelClass}>Sources</Text>
              <Text className="mb-2 font-sans text-[13px] leading-[18px] text-ink-soft">
                Pick where the money for this goal sits. You can pick more than one.
              </Text>
              {options.length === 0 ? (
                <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                  Add an account on the Home page first, then reserve money from it here.
                </Text>
              ) : (
                <View className="gap-3">
                  {[...byAccount.entries()].map(([accountId, list]) => (
                    <View key={accountId} className="rounded-2xl border border-verdigris-deep bg-ground-hi px-4 py-3">
                      <Text className="mb-1 font-sans-semibold text-[14px] leading-5 text-ink-bright">
                        {list[0].account_name}
                      </Text>
                      {list.map((o) => (
                        <SourceRow
                          key={o.allocation_id}
                          option={o}
                          showLabel={list.length > 1 || o.label !== o.account_name}
                          pick={picks.get(o.allocation_id)}
                          onToggle={() => togglePick(o)}
                          onChange={(patch) => setPick(o.allocation_id, patch)}
                          formatRM={formatRM}
                        />
                      ))}
                    </View>
                  ))}
                </View>
              )}
              {picks.size > 0 && Number.isFinite(targetNum) && targetNum > 0 && (
                <Text className={hintClass}>
                  Fixed reservations: {formatRM(reservedFixed, { decimals: true })} of {formatRM(targetNum)} target
                  {[...picks.values()].some((p) => p.mode === "rest") ? " (plus whatever's left in the rest)" : ""}
                </Text>
              )}
            </View>
          )}

          <View className="mb-6">
            <Text className={labelClass}>Note (optional)</Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Anything to remember about this goal"
              placeholderTextColor={palette.inkFaint}
              multiline
              className={fieldClass + " py-3"}
            />
          </View>

          <View className="gap-3">
            <SilverButton
              label={isSaving ? "Saving..." : isEditing ? "Save changes" : "Add goal"}
              onPress={handleSave}
              disabled={!isComplete || isSaving}
              full
            />

            {isEditing && !isCompleted && activeCount > 1 && (
              <View className="flex-row gap-3">
                <View className="flex-1">
                  <SilverButton
                    label="Move up"
                    variant="secondary"
                    full
                    disabled={activeIndex <= 0}
                    accessibilityLabel="Move up: funded sooner when an account runs short"
                    onPress={() => run(() => moveGoal({ id: goal!.id, direction: -1 }), false)}
                  />
                </View>
                <View className="flex-1">
                  <SilverButton
                    label="Move down"
                    variant="secondary"
                    full
                    disabled={activeIndex < 0 || activeIndex >= activeCount - 1}
                    onPress={() => run(() => moveGoal({ id: goal!.id, direction: 1 }), false)}
                  />
                </View>
              </View>
            )}

            {isEditing && !isCompleted && (
              <>
                <SilverButton
                  label={isCompleting ? "Completing..." : "Mark as complete"}
                  variant="secondary"
                  full
                  disabled={isCompleting}
                  onPress={() => run(() => completeGoal(goal!.id))}
                />
                <Text className="-mt-1 font-sans text-[12px] leading-4 text-ink-soft">
                  {"Use this once you've spent the money on the goal. Its current amount is kept and its reservations are released."}
                </Text>
              </>
            )}

            {isCompleted && (
              <SilverButton
                label={isReopening ? "Reopening..." : "Reopen goal"}
                variant="secondary"
                full
                disabled={isReopening}
                onPress={() => run(() => reopenGoal(goal!.id))}
              />
            )}

            {isEditing && (
              <SilverButton label="Delete goal" variant="danger" full onPress={() => onRequestDelete(goal!)} />
            )}
            <SilverButton label="Cancel" variant="secondary" onPress={onClose} full />
          </View>
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}

function SourceRow({
  option,
  showLabel,
  pick,
  onToggle,
  onChange,
  formatRM,
}: {
  option: GoalSourceOption;
  showLabel: boolean;
  pick: Pick | undefined;
  onToggle: () => void;
  onChange: (patch: Partial<Pick>) => void;
  formatRM: ReturnType<typeof useFormatRM>["formatRM"];
}) {
  const selected = !!pick;
  const amount = pick ? parseAmount(pick.amount) : 0;
  const overFree = pick?.mode === "amount" && amount > option.free + 0.005;

  return (
    <View className="py-2">
      <TouchableOpacity
        onPress={onToggle}
        activeOpacity={PRESSED_OPACITY}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected }}
        accessibilityLabel={`${option.account_name} ${showLabel ? option.label : ""}, ${formatRM(option.free)} unreserved`}
        className="min-h-11 flex-row items-center gap-3"
      >
        <Ionicons
          name={selected ? "checkbox" : "square-outline"}
          size={22}
          color={selected ? palette.verdigrisLt : palette.inkSoft}
        />
        <View className="flex-1">
          {showLabel && (
            <Text className="font-sans-medium text-[14px] leading-5 text-ink" numberOfLines={1}>
              {option.label}
            </Text>
          )}
          <Text className="font-sans text-[13px] leading-[18px] text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
            {formatRM(option.free, { decimals: true })} unreserved of {formatRM(option.value, { decimals: true })}
          </Text>
        </View>
      </TouchableOpacity>

      {pick && (
        <View className="mt-2 gap-2 pl-[34px]">
          <View className="flex-row gap-2">
            {(["amount", "rest"] as const).map((m) => (
              <TouchableOpacity
                key={m}
                activeOpacity={PRESSED_OPACITY}
                accessibilityRole="button"
                accessibilityState={{ selected: pick.mode === m }}
                onPress={() => {
                  if (pick.mode !== m) haptic.select();
                  onChange({ mode: m });
                }}
                className={chipClass(pick.mode === m)}
              >
                <Text maxFontSizeMultiplier={1.3} className={chipTextClass(pick.mode === m)}>
                  {m === "amount" ? "Fixed amount" : "Whatever's left"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {pick.mode === "amount" ? (
            <>
              <AmountField label="Reserve" value={pick.amount} onChangeText={(v) => onChange({ amount: v })} />
              {overFree && (
                <Text className="font-sans text-[12px] leading-4 text-ember">
                  Only {formatRM(option.free, { decimals: true })} is unreserved here. The rest will show as short
                  until you top up.
                </Text>
              )}
            </>
          ) : (
            <Text className="font-sans text-[12px] leading-4 text-ink-soft">
              {"The goal gets whatever is left here after other goals' fixed amounts. It goes up and down with the balance."}
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
