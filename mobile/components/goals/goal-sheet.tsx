import { calendarDateToIso, DateField, isoToCalendarDate } from "@/components/date-field";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { AmountField } from "@/components/silver/amount-field";
import { boxClass, chipClass, chipTextClass, fieldClass, hintClass, labelClass } from "@/components/silver/field-styles";
import { IconButton } from "@/components/silver/icon-button";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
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
import { ReactNode, useEffect, useMemo, useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import Animated, { FadeIn, useReducedMotion } from "react-native-reanimated";
import { GOAL_ICONS, goalGlyph } from "./goal-icons";

type Pick = { mode: "amount" | "rest"; amount: string };
type FormatRM = ReturnType<typeof useFormatRM>["formatRM"];

type Props = {
  visible: boolean;
  onClose: () => void;
  goal?: GoalWithProgress | null;
  /** Position of `goal` among active goals (-1 when new or completed). */
  activeIndex?: number;
  activeCount?: number;
  /** Only needed when editing (the Delete button). */
  onRequestDelete?: (goal: GoalWithProgress) => void;
  /** Rendered under the sheet title (the quick-add mode switcher). */
  switcher?: ReactNode;
  /** Inside the quick-add popup, which supplies the Modal and scrim. */
  embedded?: boolean;
};

/** Search appears once the picker list is long enough to need it. */
const SEARCH_THRESHOLD = 6;

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const parseAmount = (s: string) => Number(s.replace(/,/g, ""));
const sourceName = (o: GoalSourceOption) =>
  o.label && o.label !== o.account_name ? `${o.account_name} · ${o.label}` : o.account_name;

/**
 * Create / edit a goal. Two views inside one sheet:
 * - form: the goal itself plus only the sources already picked (one line each,
 *   one expanded at a time), so the sheet never grows with the account count;
 * - picker: a searchable list of every allocation that can back the goal.
 */
export function GoalSheet({
  visible,
  onClose,
  goal,
  activeIndex = -1,
  activeCount = 0,
  onRequestDelete,
  switcher,
  embedded,
}: Props) {
  const isEditing = !!goal;
  const isCompleted = goal?.status === "COMPLETED";
  const { formatRM } = useFormatRM();
  const { height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();

  const [view, setView] = useState<"form" | "picker">("form");
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string>(GOAL_ICONS[0].icon);
  const [target, setTarget] = useState("");
  const [date, setDate] = useState<Date | null>(null);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [picks, setPicks] = useState<Map<number, Pick>>(new Map());
  const [expanded, setExpanded] = useState<number | null>(null);

  const { data: options = [] } = useGetGoalSourceOptions(goal?.id, visible && !isCompleted);
  const optionById = useMemo(() => new Map(options.map((o) => [o.allocation_id, o])), [options]);
  const { mutateAsync: createGoal, isPending: isCreating } = useCreateGoal();
  const { mutateAsync: updateGoal, isPending: isUpdating } = useUpdateGoal();
  const { mutateAsync: completeGoal, isPending: isCompleting } = useCompleteGoal();
  const { mutateAsync: reopenGoal, isPending: isReopening } = useReopenGoal();
  const { mutateAsync: moveGoal } = useMoveGoal();
  const { error, isVisible, hideError, showError } = useErrorModal();

  useEffect(() => {
    if (!visible) return;
    setView("form");
    setExpanded(null);
    setName(goal?.name ?? "");
    setIcon(goalGlyph(goal?.icon));
    setTarget(goal ? toAmountText(goal.target_amount) : "");
    setDate(goal?.target_date ? isoToCalendarDate(goal.target_date) : null);
    setNote(goal?.note ?? "");
    setNoteOpen(!!goal?.note);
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
  const hasTarget = Number.isFinite(targetNum) && targetNum > 0;
  const reservedFixed = [...picks.values()]
    .filter((p) => p.mode === "amount")
    .reduce((s, p) => s + (parseAmount(p.amount) || 0), 0);
  const hasRest = [...picks.values()].some((p) => p.mode === "rest");

  const addSource = (o: GoalSourceOption) => {
    haptic.select();
    // Default: what the target still needs, capped at what's unreserved here.
    const needed = hasTarget ? Math.max(0, targetNum - reservedFixed) : o.free;
    const suggestion = Math.round(Math.min(o.free, needed) * 100) / 100;
    setPicks((prev) =>
      new Map(prev).set(o.allocation_id, { mode: "amount", amount: suggestion > 0 ? toAmountText(suggestion) : "" }),
    );
    setExpanded(o.allocation_id);
    setView("form");
  };

  const removeSource = (id: number) => {
    haptic.select();
    setPicks((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
    setExpanded(null);
  };

  const setPick = (id: number, patch: Partial<Pick>) =>
    setPicks((prev) => new Map(prev).set(id, { ...prev.get(id)!, ...patch }));

  const picksValid = [...picks.values()].every((p) => p.mode === "rest" || parseAmount(p.amount) > 0);
  const isComplete = !!name.trim() && hasTarget && (isCompleted || picksValid);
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

  const entering = reduceMotion ? undefined : FadeIn.duration(duration.base).easing(easeOut);
  const scrollStyle = { maxHeight: height * 0.62 };

  if (view === "picker") {
    return (
      <SheetHost visible={visible} onClose={onClose} embedded={embedded}>
        <Sheet
          title="Add a source"
          // A sub-step of the goal form: closing it returns to the form, not out of the sheet.
          onClose={() => setView("form")}
        >
          <Animated.View entering={entering}>
            <SourcePicker
              options={options.filter((o) => !picks.has(o.allocation_id))}
              hasAccounts={options.length > 0}
              onPick={addSource}
              formatRM={formatRM}
              style={{ maxHeight: height * 0.42 }}
            />
          </Animated.View>
        </Sheet>
      </SheetHost>
    );
  }

  return (
    <SheetHost visible={visible} onClose={onClose} embedded={embedded}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        title={isEditing ? "Edit goal" : "New goal"}
        subtitle={isCompleted ? "Completed goal" : "Reserve money for it from your accounts"}
        onClose={onClose}
        header={switcher}
        footer={
          <SilverButton
            label={isSaving ? "Saving..." : isEditing ? "Save changes" : "Add goal"}
            onPress={handleSave}
            disabled={!isComplete || isSaving}
            full
          />
        }
      >
        <Animated.View entering={entering}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 8 }}
            style={scrollStyle}
            keyboardShouldPersistTaps="handled"
          >
            {/* The goal */}
            <TextInput
              placeholder="Goal name, e.g. Wedding fund"
              accessibilityLabel="Goal name"
              value={name}
              onChangeText={setName}
              placeholderTextColor={palette.inkFaint}
              className={fieldClass + " py-3"}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              className="mt-3"
              contentContainerStyle={{ gap: 8 }}
            >
              {GOAL_ICONS.map((g) => {
                const selected = icon === g.icon;
                return (
                  <TouchableOpacity
                    key={g.icon}
                    activeOpacity={PRESSED_OPACITY}
                    accessibilityRole="button"
                    accessibilityLabel={`Icon: ${g.label}`}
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
            </ScrollView>

            <View className="mt-4 flex-row gap-3">
              <View className="flex-1">
                <AmountField label="Target" value={target} onChangeText={setTarget} />
              </View>
              <View className="flex-1">
                <View className="flex-row items-center justify-between">
                  <Text className={labelClass}>By (optional)</Text>
                  {date && (
                    <TouchableOpacity
                      onPress={() => setDate(null)}
                      accessibilityRole="button"
                      accessibilityLabel="Clear target date"
                      hitSlop={10}
                    >
                      <Text className="mb-1.5 font-sans text-[13px] leading-4 text-ink underline">Clear</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <DateField value={date} onChange={setDate} accentColor={palette.verdigrisLt} />
              </View>
            </View>

            {/* Sources: only what's picked, never the whole account list */}
            {!isCompleted && (
              <View className="mt-6">
                <View className="mb-1 flex-row items-baseline justify-between">
                  <Text className="font-sans-semibold text-[15px] leading-5 text-ink-bright">Sources</Text>
                  {picks.size > 0 && hasTarget && (
                    <Text className="font-sans text-[13px] leading-[18px] text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                      {formatRM(reservedFixed)} of {formatRM(targetNum)}
                      {hasRest ? " + rest" : ""}
                    </Text>
                  )}
                </View>

                {[...picks.entries()].map(([id, p]) => (
                  <PickedSource
                    key={id}
                    option={optionById.get(id)}
                    pick={p}
                    open={expanded === id}
                    onToggle={() => {
                      haptic.select();
                      setExpanded(expanded === id ? null : id);
                    }}
                    onChange={(patch) => setPick(id, patch)}
                    onRemove={() => removeSource(id)}
                    formatRM={formatRM}
                  />
                ))}

                <TouchableOpacity
                  onPress={() => {
                    haptic.select();
                    setView("picker");
                  }}
                  activeOpacity={PRESSED_OPACITY}
                  accessibilityRole="button"
                  accessibilityLabel="Add a source"
                  className="min-h-12 flex-row items-center gap-2"
                >
                  <Ionicons name="add-circle-outline" size={20} color={palette.verdigrisLt} />
                  <Text className="font-sans-semibold text-[14px] leading-5 text-verdigris-lt">
                    {picks.size === 0 ? "Choose where the money sits" : "Add another source"}
                  </Text>
                </TouchableOpacity>
                {picks.size === 0 && (
                  <Text className="font-sans text-[13px] leading-[18px] text-ink-soft">
                    Without a source the goal stays at RM0. You can add one later.
                  </Text>
                )}
              </View>
            )}

            {/* Note, tucked away until wanted */}
            <View className="mt-5">
              {noteOpen ? (
                <>
                  <Text className={labelClass}>Note</Text>
                  <TextInput
                    value={note}
                    onChangeText={setNote}
                    placeholder="Anything to remember about this goal"
                    placeholderTextColor={palette.inkFaint}
                    multiline
                    autoFocus={!goal?.note}
                    className={fieldClass + " py-3"}
                  />
                </>
              ) : (
                <TouchableOpacity
                  onPress={() => setNoteOpen(true)}
                  activeOpacity={PRESSED_OPACITY}
                  accessibilityRole="button"
                  className="min-h-11 flex-row items-center gap-2 self-start"
                >
                  <Ionicons name="create-outline" size={18} color={palette.inkSoft} />
                  <Text className="font-sans text-[14px] leading-5 text-ink-soft">Add a note</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Managing an existing goal */}
            {isEditing && (
              <View className="mt-6 pt-4" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
                {!isCompleted && activeCount > 1 && (
                  <View className="mb-3 flex-row items-center justify-between">
                    <View className="flex-1 pr-3">
                      <Text className="font-sans-semibold text-[14px] leading-5 text-ink">
                        Priority: {activeIndex + 1} of {activeCount}
                      </Text>
                      <Text className="font-sans text-[12px] leading-4 text-ink-soft">
                        Higher priority goals keep their money first when an account runs short.
                      </Text>
                    </View>
                    <IconButton
                      icon="arrow-up"
                      label="Raise priority"
                      disabled={activeIndex <= 0}
                      onPress={() => run(() => moveGoal({ id: goal!.id, direction: -1 }), false)}
                    />
                    <IconButton
                      icon="arrow-down"
                      label="Lower priority"
                      disabled={activeIndex < 0 || activeIndex >= activeCount - 1}
                      onPress={() => run(() => moveGoal({ id: goal!.id, direction: 1 }), false)}
                    />
                  </View>
                )}

                <View className="flex-row gap-3">
                  <View className="flex-1">
                    {isCompleted ? (
                      <SilverButton
                        label={isReopening ? "Reopening..." : "Reopen"}
                        variant="secondary"
                        full
                        disabled={isReopening}
                        onPress={() => run(() => reopenGoal(goal!.id))}
                      />
                    ) : (
                      <SilverButton
                        label={isCompleting ? "Completing..." : "Mark complete"}
                        variant="secondary"
                        full
                        disabled={isCompleting}
                        accessibilityLabel="Mark complete: keeps the amount and releases the reservations"
                        onPress={() => run(() => completeGoal(goal!.id))}
                      />
                    )}
                  </View>
                  <View className="flex-1">
                    <SilverButton label="Delete" variant="danger" full onPress={() => onRequestDelete?.(goal!)} />
                  </View>
                </View>
                {!isCompleted && (
                  <Text className={hintClass}>
                    {"Mark complete once you've spent the money on it. The amount is kept and its reservations are released."}
                  </Text>
                )}
              </View>
            )}
          </ScrollView>
        </Animated.View>
      </Sheet>
    </SheetHost>
  );
}

/** One picked source: a single line that opens to edit how much it reserves. */
function PickedSource({
  option,
  pick,
  open,
  onToggle,
  onChange,
  onRemove,
  formatRM,
}: {
  option: GoalSourceOption | undefined;
  pick: Pick;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<Pick>) => void;
  onRemove: () => void;
  formatRM: FormatRM;
}) {
  const reduceMotion = useReducedMotion();
  const amount = parseAmount(pick.amount);
  const free = option?.free ?? 0;
  const overFree = pick.mode === "amount" && amount > free + 0.005;
  const title = option ? sourceName(option) : "Removed allocation";
  const valueLabel =
    pick.mode === "rest" ? "Whatever's left" : amount > 0 ? formatRM(amount, { decimals: !Number.isInteger(amount) }) : "Set amount";

  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}>
      <TouchableOpacity
        onPress={onToggle}
        activeOpacity={PRESSED_OPACITY}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}, ${valueLabel}${overFree ? ", more than is unreserved" : ""}`}
        className="min-h-[52px] flex-row items-center gap-3"
      >
        <View className="flex-1">
          <Text className="font-sans-medium text-[14px] leading-5 text-ink" numberOfLines={1}>
            {title}
          </Text>
          {overFree && !open && (
            <Text className="font-sans text-[12px] leading-4 text-ember">More than is unreserved</Text>
          )}
        </View>
        <Text
          className={`font-sans-semibold text-[14px] leading-5 ${amount > 0 || pick.mode === "rest" ? "text-ink" : "text-ember"}`}
          style={{ fontVariant: ["tabular-nums"] }}
        >
          {valueLabel}
        </Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={palette.inkSoft} />
      </TouchableOpacity>

      {open && (
        <Animated.View
          entering={reduceMotion ? undefined : FadeIn.duration(duration.fast).easing(easeOut)}
          className="gap-3 pb-4"
        >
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
            <View>
              <AmountField label="Reserve" value={pick.amount} onChangeText={(v) => onChange({ amount: v })} />
              <Text className={overFree ? "mt-1.5 font-sans text-[12px] leading-4 text-ember" : hintClass}>
                {overFree
                  ? `Only ${formatRM(free, { decimals: true })} is unreserved here. The rest shows as short until you top up.`
                  : `${formatRM(free, { decimals: true })} unreserved of ${formatRM(option?.value ?? 0, { decimals: true })}`}
              </Text>
            </View>
          ) : (
            <Text className="font-sans text-[12px] leading-4 text-ink-soft">
              {"Gets whatever is left here after other goals' fixed amounts, so it rises and falls with the balance."}
            </Text>
          )}

          <TouchableOpacity
            onPress={onRemove}
            activeOpacity={PRESSED_OPACITY}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${title}`}
            className="min-h-11 flex-row items-center gap-1.5 self-start"
          >
            <Ionicons name="close-circle-outline" size={16} color={palette.ember} />
            <Text className="font-sans-semibold text-[14px] leading-5 text-ember">Remove source</Text>
          </TouchableOpacity>
        </Animated.View>
      )}
    </View>
  );
}

/** Every allocation that can back the goal, grouped by account, searchable when long. */
function SourcePicker({
  options,
  hasAccounts,
  onPick,
  formatRM,
  style,
}: {
  options: GoalSourceOption[];
  /** Accounts exist, so an empty list means every one is already picked. */
  hasAccounts: boolean;
  onPick: (o: GoalSourceOption) => void;
  formatRM: FormatRM;
  style: { maxHeight: number };
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((o) => `${o.account_name} ${o.label} ${o.category}`.toLowerCase().includes(q))
    : options;

  const groups = new Map<number, GoalSourceOption[]>();
  for (const o of filtered) groups.set(o.account_id, [...(groups.get(o.account_id) ?? []), o]);

  return (
    <View>
      {options.length >= SEARCH_THRESHOLD && (
        <View className={`${boxClass.replace("min-h-[52px]", "min-h-[44px]")} mb-2`}>
          <Ionicons name="search" size={18} color={palette.inkSoft} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search accounts"
            placeholderTextColor={palette.inkFaint}
            accessibilityLabel="Search accounts"
            autoCorrect={false}
            className="ml-2 flex-1 font-sans text-[16px] leading-[22px] text-ink"
          />
          {!!query && (
            <TouchableOpacity onPress={() => setQuery("")} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
              <Ionicons name="close-circle" size={18} color={palette.inkSoft} />
            </TouchableOpacity>
          )}
        </View>
      )}

      <ScrollView style={style} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {options.length === 0 ? (
          <Text className="py-2 font-sans text-[14px] leading-5 text-ink-soft">
            {hasAccounts
              ? "Every account is already a source for this goal."
              : "No accounts yet. Add one on the Home page, then reserve money from it here."}
          </Text>
        ) : filtered.length === 0 ? (
          <Text className="py-2 font-sans text-[14px] leading-5 text-ink-soft">No account matches “{query.trim()}”.</Text>
        ) : (
          [...groups.values()].map((list, gi) => (
            <View key={list[0].account_id} className={gi === 0 ? "" : "mt-3"}>
              <Text className="mb-0.5 font-sans-semibold text-[13px] leading-4 text-ink-soft">{list[0].account_name}</Text>
              {list.map((o, i) => {
                const full = o.free <= 0.005;
                return (
                  <TouchableOpacity
                    key={o.allocation_id}
                    onPress={() => onPick(o)}
                    activeOpacity={PRESSED_OPACITY}
                    accessibilityRole="button"
                    accessibilityLabel={`${sourceName(o)}, ${full ? "fully reserved" : `${formatRM(o.free)} unreserved`}`}
                    className="min-h-12 flex-row items-center gap-3"
                    style={i === list.length - 1 ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
                  >
                    <View className="flex-1">
                      <Text className="font-sans-medium text-[15px] leading-5 text-ink" numberOfLines={1}>
                        {o.label || o.account_name}
                      </Text>
                      <Text className="font-sans text-[12px] leading-4 text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
                        {o.category.charAt(0) + o.category.slice(1).toLowerCase()} · {formatRM(o.value)} total
                      </Text>
                    </View>
                    <Text
                      className={`font-sans-semibold text-[14px] leading-5 ${full ? "text-ink-soft" : "text-ink"}`}
                      style={{ fontVariant: ["tabular-nums"] }}
                    >
                      {full ? "Fully reserved" : `${formatRM(o.free)} free`}
                    </Text>
                    <Ionicons name="add" size={18} color={palette.verdigrisLt} />
                  </TouchableOpacity>
                );
              })}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}
