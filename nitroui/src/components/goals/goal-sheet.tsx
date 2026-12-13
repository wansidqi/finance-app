import { useEffect, useMemo, useRef, useState } from "react";
import {
  ScrollView,
  ScrollViewContent,
  TapGestureRecognizer,
  TextInput,
  View,
} from "nitro-ui-renderer";
import { formatFriendlyDate } from "../../constants/format";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import { useFormatRM } from "../../hooks/use-format-rm";
import type { GoalSourceInput, GoalSourceOption, GoalWithProgress } from "../../interface/goal";
import {
  completeGoal,
  createGoal,
  deleteGoal,
  getGoalSourceOptions,
  getGoals,
  moveGoal,
  reopenGoal,
  updateGoal,
} from "../../local/goal-service";
import { round2 } from "../../local/money";
import { isValidIsoDate, pickDate } from "../../platform/date-picker";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AppText } from "../silver/app-text";
import { errorText, fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { IconButton } from "../silver/icon-button";
import { MoneyInput } from "../silver/money-input";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SilverIcon } from "../silver/silver-icon";

// Pixel port of mobile/components/goals/goal-sheet.tsx. Two views inside
// one fill sheet:
// - form: the goal itself plus only the sources already picked (two short
//   editable lines each), so the sheet never grows with the account count;
// - picker: a searchable list of every allocation that can back the goal.
//
// Nitro adaptations (prop signature unchanged from the existing nitro
// sheet: visible / onClose / goal / onSaved):
// - Mobile's activeIndex/activeCount props are derived here from
//   getGoals() (active goals in priority order); delete is confirmed
//   in-sheet via ConfirmDeleteModal instead of the parent's
//   onRequestDelete; the quick-add switcher/embedded props have no nitro
//   call site and are not carried over.
// - The icon row wraps instead of scrolling horizontally (the nitro
//   ScrollView has no horizontal mode); each 44px tile keeps mobile's
//   geometry exactly.
// - The target date is the shared field-box look with a native picker
//   (platform/date-picker) and a Clear action in the label row, matching
//   mobile's DateField + Clear; the shared silver DateField always renders
//   its own label, so the box is drawn here from the same field styles.
// - Displayed source amounts go through useFormatRM, so hide-amounts masks
//   them (RM****) exactly as in mobile; the editable amount inputs stay
//   visible. Reanimated entering animations are dropped, as in the other
//   nitro sheets.
// - Inline errors + a footer save that stays disabled while invalid
//   (mobile disables the save; nitro sheets also show the reason).

/** Port of mobile/components/goals/goal-icons.ts GOAL_ICONS (first is the fallback). */
export const GOAL_ICONS: { icon: string; label: string }[] = [
  { icon: "wallet-outline", label: "Savings" },
  { icon: "heart-outline", label: "Wedding" },
  { icon: "shield-checkmark-outline", label: "Emergency" },
  { icon: "car-outline", label: "Car" },
  { icon: "home-outline", label: "Home" },
  { icon: "airplane-outline", label: "Travel" },
  { icon: "moon-outline", label: "Hajj or umrah" },
  { icon: "school-outline", label: "Education" },
  { icon: "musical-notes-outline", label: "Leisure" },
  { icon: "gift-outline", label: "Gift" },
  { icon: "medkit-outline", label: "Health" },
  { icon: "phone-portrait-outline", label: "Gadget" },
];

const DEFAULT_ICON = GOAL_ICONS[0].icon;

export function goalGlyph(icon: string | null | undefined): string {
  return icon && GOAL_ICONS.some((g) => g.icon === icon) ? icon : DEFAULT_ICON;
}

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When set, the sheet edits this goal instead of creating a new one. */
  goal?: GoalWithProgress | null;
  onSaved?: () => void;
};

type Pick = { mode: "amount" | "rest"; amount: string };
type FormatRM = ReturnType<typeof useFormatRM>["formatRM"];

/** Search appears once the picker list is long enough to need it. */
const SEARCH_THRESHOLD = 6;

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const parseAmount = (s: string) => Number(s.replace(/,/g, ""));
const sourceName = (o: GoalSourceOption) =>
  o.label && o.label !== o.account_name ? `${o.account_name} · ${o.label}` : o.account_name;

export function GoalSheet({ visible, onClose, goal, onSaved }: Props) {
  const isEditing = !!goal;
  const isCompleted = goal?.status === "COMPLETED";
  const { formatRM } = useFormatRM();
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [view, setView] = useState<"form" | "picker">("form");
  const [name, setName] = useState("");
  const [icon, setIcon] = useState<string>(DEFAULT_ICON);
  const [target, setTarget] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [folder, setFolder] = useState("");
  const [folderInputKey, setFolderInputKey] = useState(0);
  const [picks, setPicks] = useState<Map<number, Pick>>(new Map());
  // Only matters once a source exists (with none, the "add" link always shows).
  // Open when editing; a new goal's first source opens it via addSource.
  const [sourcesOpen, setSourcesOpen] = useState(false);

  const [options, setOptions] = useState<GoalSourceOption[]>([]);
  const [allGoals, setAllGoals] = useState<GoalWithProgress[]>([]);
  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState({ name: false, target: false, targetDate: false });
  const [busy, setBusy] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [moving, setMoving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const acting = completing || reopening || moving;

  useEffect(() => {
    if (!visible) return;
    setView("form");
    setName(goal?.name ?? "");
    setIcon(goalGlyph(goal?.icon?.trim() ? goal.icon.trim() : null));
    setTarget(goal ? toAmountText(goal.target_amount) : "");
    setTargetDate(goal?.target_date ? String(goal.target_date).slice(0, 10) : "");
    setNote(goal?.note ?? "");
    setNoteOpen(!!goal?.note);
    setFolder(goal?.folder ?? "");
    setFolderInputKey((k) => k + 1);
    setSourcesOpen(!!goal);
    setPicks(
      new Map(
        (goal?.sources ?? []).map((s) => [
          s.allocation_id,
          s.earmark_amount == null
            ? { mode: "rest" as const, amount: "" }
            : { mode: "amount" as const, amount: toAmountText(s.earmark_amount) },
        ]),
      ),
    );
    setAttempted(false);
    setTouched({ name: false, target: false, targetDate: false });
    setConfirmingDelete(false);
    setSeedKey((k) => k + 1);
  }, [visible, goal]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    getGoals()
      .then((goals) => {
        if (!cancelled) setAllGoals(goals);
      })
      .catch(() => {
        if (!cancelled) setAllGoals([]);
      });
    if (!isCompleted) {
      getGoalSourceOptions(goal?.id)
        .then((opts) => {
          if (!cancelled) setOptions(opts);
        })
        .catch(() => {
          if (!cancelled) setOptions([]);
        });
    }
    return () => {
      cancelled = true;
    };
  }, [visible, goal?.id, isCompleted]);

  const optionById = useMemo(() => new Map(options.map((o) => [o.allocation_id, o])), [options]);
  const existingFolders = useMemo(
    () =>
      [...new Set(allGoals.map((g) => g.folder?.trim()).filter((f): f is string => !!f))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [allGoals],
  );
  // Mobile's activeIndex/activeCount props, derived from the goals list
  // (active goals in priority order, then completed).
  const activeGoals = useMemo(() => allGoals.filter((g) => g.status !== "COMPLETED"), [allGoals]);
  const activeIndex = goal ? activeGoals.findIndex((g) => g.id === goal.id) : -1;
  const activeCount = activeGoals.length;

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
    const suggestion = round2(Math.min(o.free, needed));
    setPicks((prev) =>
      new Map(prev).set(o.allocation_id, { mode: "amount", amount: suggestion > 0 ? toAmountText(suggestion) : "" }),
    );
    setView("form");
    // Show the source just added so its amount can be checked.
    setSourcesOpen(true);
  };

  const removeSource = (id: number) => {
    haptic.select();
    setPicks((prev) => {
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  };

  const setPick = (id: number, patch: Partial<Pick>) =>
    setPicks((prev) => new Map(prev).set(id, { ...prev.get(id)!, ...patch }));

  const picksValid = [...picks.values()].every((p) => p.mode === "rest" || parseAmount(p.amount) > 0);
  const sourcesSummary = hasTarget
    ? `${formatRM(reservedFixed)} of ${formatRM(targetNum)}${hasRest ? " + rest" : ""}`
    : `${picks.size} ${picks.size === 1 ? "source" : "sources"}`;

  const errors = {
    name: name.trim() ? null : "Goal name is required",
    target:
      target.trim() === "" || !(Number.isFinite(targetNum) && targetNum > 0)
        ? "Enter a target above RM 0"
        : null,
    targetDate:
      targetDate.trim() && !isValidIsoDate(targetDate.trim())
        ? "Enter the target date as YYYY-MM-DD"
        : null,
  };
  const isComplete = !!name.trim() && hasTarget && (isCompleted || picksValid) && !errors.targetDate;

  const reportError = (err: unknown) => {
    haptic.error();
    showError({ message: err instanceof Error ? err.message : String(err) });
  };

  const refreshLists = async () => {
    try {
      setAllGoals(await getGoals());
    } catch {
      // Keep the lists we have; the move itself already succeeded.
    }
  };

  const run = async (fn: () => Promise<unknown>, close = true) => {
    try {
      await fn();
      haptic.success();
      if (close) onClose();
    } catch (err) {
      reportError(err);
    }
  };

  const handleSave = async () => {
    setAttempted(true);
    if (!isComplete) return;
    setBusy(true);
    try {
      await run(async () => {
        const sources: GoalSourceInput[] = [...picks.entries()].map(([allocation_id, p]) => ({
          allocation_id,
          earmark_amount: p.mode === "rest" ? null : parseAmount(p.amount),
        }));
        const fields = {
          name: name.trim(),
          icon,
          target_amount: targetNum,
          target_date: targetDate.trim() || null,
          note: note.trim() || null,
          folder: folder.trim() || null,
        };
        if (goal) {
          await updateGoal(goal.id, isCompleted ? fields : { ...fields, sources });
        } else {
          await createGoal({ ...fields, sources });
        }
        onSaved?.();
      });
    } finally {
      setBusy(false);
    }
  };

  const handleComplete = async () => {
    if (!goal) return;
    setCompleting(true);
    await run(() => completeGoal(goal.id));
    setCompleting(false);
  };

  const handleReopen = async () => {
    if (!goal) return;
    setReopening(true);
    await run(() => reopenGoal(goal.id));
    setReopening(false);
  };

  const handleMove = async (direction: -1 | 1) => {
    if (!goal) return;
    setMoving(true);
    await run(async () => {
      await moveGoal(goal.id, direction);
      await refreshLists();
      onSaved?.();
    }, false);
    setMoving(false);
  };

  const handleDelete = async () => {
    if (!goal) return;
    setDeleting(true);
    try {
      await deleteGoal(goal.id);
      haptic.success();
      setConfirmingDelete(false);
      onSaved?.();
      onClose();
    } catch (err) {
      setConfirmingDelete(false);
      reportError(err);
    } finally {
      setDeleting(false);
    }
  };

  if (view === "picker") {
    return (
      <>
        <SheetHost visible={visible} onClose={onClose}>
          <Sheet
            fill
            title="Add a source"
            // A sub-step of the goal form: closing it returns to the form, not out of the sheet.
            onClose={() => setView("form")}
          >
            <SourcePicker
              options={options.filter((o) => !picks.has(o.allocation_id))}
              hasAccounts={options.length > 0}
              onPick={addSource}
              formatRM={formatRM}
            />
          </Sheet>
        </SheetHost>
        <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      </>
    );
  }

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title={isEditing ? "Edit goal" : "New goal"}
          subtitle={isCompleted ? "Completed goal" : "Reserve money for it from your accounts"}
          onClose={onClose}
          footer={
            <SilverButton
              label={isEditing ? "Save changes" : "Add goal"}
              variant="primary"
              full
              loading={busy}
              disabled={!isComplete || busy}
              onPress={handleSave}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              {/* The goal */}
              <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                <TextInput
                  key={`name-${seedKey}`}
                  defaultValue={name}
                  placeholder="Goal name, e.g. Wedding fund"
                  isUserInteractionEnabled={!busy}
                  layout={{ flex: 1 }}
                  onTextChanged={(change) => {
                    setName(change.text);
                    setTouched((t) => ({ ...t, name: true }));
                  }}
                />
              </View>
              {attempted || touched.name ? (
                errors.name ? (
                  <AppText {...errorText()}>{errors.name}</AppText>
                ) : null
              ) : null}

              <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
                {GOAL_ICONS.map((g) => (
                  <IconTile
                    key={g.icon}
                    icon={g.icon}
                    label={g.label}
                    selected={icon === g.icon}
                    disabled={busy}
                    onSelect={() => setIcon(g.icon)}
                  />
                ))}
              </View>

              <View layout={{ flexDirection: "row", gap: 12, marginTop: 16 }}>
                <View layout={{ flex: 1 }}>
                  <AppText {...fieldLabelText()}>Target</AppText>
                  <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                    <AppText fontSize={16} lineHeight={22} color={palette.inkSoft} layout={{ marginRight: 8 }}>
                      RM
                    </AppText>
                    <MoneyInput
                      placeholder="0.00"
                      value={target}
                      onChangeText={(v) => {
                        setTarget(v);
                        setTouched((t) => ({ ...t, target: true }));
                      }}
                      editable={!busy}
                      layout={{ flex: 1 }}
                    />
                  </View>
                  {attempted || touched.target ? (
                    errors.target ? (
                      <AppText {...errorText()}>{errors.target}</AppText>
                    ) : null
                  ) : null}
                </View>
                <View layout={{ flex: 1 }}>
                  <View layout={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <AppText {...fieldLabelText()}>By (optional)</AppText>
                    {targetDate.trim() ? (
                      <ClearDateButton
                        disabled={busy}
                        onClear={() => {
                          setTargetDate("");
                          setTouched((t) => ({ ...t, targetDate: true }));
                        }}
                      />
                    ) : null}
                  </View>
                  <GoalDateField
                    value={targetDate}
                    onChange={(iso) => {
                      setTargetDate(iso);
                      setTouched((t) => ({ ...t, targetDate: true }));
                    }}
                    disabled={busy}
                  />
                  {attempted || touched.targetDate ? (
                    errors.targetDate ? (
                      <AppText {...errorText()}>{errors.targetDate}</AppText>
                    ) : null
                  ) : null}
                </View>
              </View>

              <View layout={{ marginTop: 16 }}>
                <AppText {...fieldLabelText()}>Folder (optional)</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`folder-${seedKey}-${folderInputKey}`}
                    defaultValue={folder}
                    placeholder='e.g., "Family", "Long term"'
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setFolder(change.text)}
                  />
                </View>
                {existingFolders.length > 0 ? (
                  <View layout={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                    {existingFolders.map((f) => (
                      <FolderChip
                        key={f}
                        label={f}
                        selected={folder === f}
                        disabled={busy}
                        onSelect={() => {
                          haptic.select();
                          setFolder(f);
                          // The folder input is uncontrolled in nitro, so
                          // remount it to show the chip's value.
                          setFolderInputKey((k) => k + 1);
                        }}
                      />
                    ))}
                  </View>
                ) : null}
              </View>

              {/* Sources: only what's picked, never the whole account list */}
              {!isCompleted ? (
                <View layout={{ marginTop: 20 }}>
                  {/* With no source yet there is nothing to fold: the invitation to add one stays
                      in view. Once one exists, the header becomes the fold toggle and its
                      summary stays readable while folded. */}
                  {picks.size === 0 ? (
                    <View layout={{ minHeight: 44, flexDirection: "row", alignItems: "center" }}>
                      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.inkBright}>
                        Sources
                      </AppText>
                    </View>
                  ) : (
                    <SourcesHeader
                      summary={sourcesSummary}
                      invalid={!picksValid && !sourcesOpen}
                      open={sourcesOpen}
                      disabled={busy}
                      onToggle={() => {
                        haptic.select();
                        setSourcesOpen((o) => !o);
                      }}
                    />
                  )}

                  {sourcesOpen || picks.size === 0 ? (
                    <View>
                      {[...picks.entries()].map(([id, p]) => (
                        <PickedSource
                          key={id}
                          option={optionById.get(id)}
                          pick={p}
                          onChange={(patch) => setPick(id, patch)}
                          onRemove={() => removeSource(id)}
                          formatRM={formatRM}
                          disabled={busy}
                        />
                      ))}

                      <AddSourceLink
                        label={picks.size === 0 ? "Choose where the money sits" : "Add another source"}
                        disabled={busy}
                        onPress={() => {
                          haptic.select();
                          setView("picker");
                        }}
                      />
                      {picks.size === 0 ? (
                        <AppText fontSize={13} lineHeight={18} color={palette.inkSoft}>
                          Without a source the goal stays at RM0. You can add one later.
                        </AppText>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              ) : null}

              {/* Note, tucked away until wanted */}
              <View layout={{ marginTop: 20 }}>
                {noteOpen ? (
                  <View>
                    <AppText {...fieldLabelText()}>Note</AppText>
                    <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                      <TextInput
                        key={`note-${seedKey}`}
                        defaultValue={note}
                        placeholder="Anything to remember about this goal"
                        multiline
                        isUserInteractionEnabled={!busy}
                        layout={{ flex: 1, height: 88 }}
                        onTextChanged={(change) => setNote(change.text)}
                      />
                    </View>
                  </View>
                ) : (
                  <AddNoteLink
                    disabled={busy}
                    onPress={() => setNoteOpen(true)}
                  />
                )}
              </View>

              {/* Managing an existing goal */}
              {isEditing ? (
                <View layout={{ marginTop: 24 }}>
                  <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
                  <View layout={{ paddingTop: 16 }}>
                    {!isCompleted && activeCount > 1 ? (
                      <View
                        layout={{
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                          marginBottom: 12,
                        }}
                      >
                        <View layout={{ flex: 1, paddingRight: 12 }}>
                          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink}>
                            {`Priority: ${activeIndex + 1} of ${activeCount}`}
                          </AppText>
                          <AppText fontSize={12} lineHeight={16} color={palette.inkSoft}>
                            Higher priority goals keep their money first when an account runs short.
                          </AppText>
                        </View>
                        <IconButton
                          icon="arrow-up"
                          label="Raise priority"
                          disabled={acting || busy || activeIndex <= 0}
                          onPress={() => handleMove(-1)}
                        />
                        <IconButton
                          icon="arrow-down"
                          label="Lower priority"
                          disabled={acting || busy || activeIndex < 0 || activeIndex >= activeCount - 1}
                          onPress={() => handleMove(1)}
                        />
                      </View>
                    ) : null}

                    <View layout={{ flexDirection: "row", gap: 12 }}>
                      <View layout={{ flex: 1 }}>
                        {isCompleted ? (
                          <SilverButton
                            label={reopening ? "Reopening" : "Reopen"}
                            variant="secondary"
                            full
                            loading={reopening}
                            disabled={reopening || acting}
                            onPress={handleReopen}
                          />
                        ) : (
                          <SilverButton
                            label={completing ? "Completing" : "Mark complete"}
                            variant="secondary"
                            full
                            loading={completing}
                            disabled={completing || acting}
                            onPress={handleComplete}
                          />
                        )}
                      </View>
                      <View layout={{ flex: 1 }}>
                        <SilverButton
                          label="Delete"
                          variant="danger"
                          full
                          disabled={busy || acting}
                          onPress={() => setConfirmingDelete(true)}
                        />
                      </View>
                    </View>
                    {!isCompleted ? (
                      <AppText {...hintText()}>
                        {"Mark complete once you've spent the money on it. The amount is kept and its reservations are released."}
                      </AppText>
                    ) : null}
                  </View>
                </View>
              ) : null}
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        visible={confirmingDelete}
        title="Delete this goal?"
        description={`“${goal?.name ?? ""}” and its source reservations will be removed. This cannot be undone.`}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
    </>
  );
}

function IconTile({
  icon,
  label,
  selected,
  disabled,
  onSelect,
}: {
  icon: string;
  label: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  void label;
  const latest = useRef({ onSelect, disabled, selected });
  latest.current = { onSelect, disabled, selected };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled || latest.current.selected) return;
      haptic.select();
      latest.current.onSelect();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", borderWidth: 1 }}
      style={{
        background: selected ? palette.verdigrisDeep : "transparent",
        borderColor: selected ? palette.verdigrisLt : palette.verdigrisDeep,
        cornerRadius: 12,
        opacity: disabled ? 0.5 : 1,
      }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={icon} size={20} color={selected ? palette.inkBright : palette.ink} />
    </View>
  );
}

/** Label-less date box (mobile's DateField as used here): calendar icon, friendly date, chevron. */
function GoalDateField({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (iso: string) => void;
  disabled: boolean;
}) {
  const [picking, setPicking] = useState(false);
  const latest = useRef({ value, onChange, disabled });
  latest.current = { value, onChange, disabled };
  const pickingRef = useRef(false);

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      const { value: current, onChange: emit, disabled: isDisabled } = latest.current;
      if (isDisabled || pickingRef.current) return;
      haptic.select();
      pickingRef.current = true;
      setPicking(true);
      pickDate(isValidIsoDate(current.trim()) ? current.trim() : undefined)
        .then((picked) => {
          if (picked) emit(picked);
        })
        .catch(() => {
          // No screen / already open: leave the field as it was.
        })
        .finally(() => {
          pickingRef.current = false;
          setPicking(false);
        });
    };
    return recognizer;
  }, []);

  const valid = isValidIsoDate(value.trim());
  const display = valid ? formatFriendlyDate(value.trim()) : value.trim() || "Select date";
  const inactive = disabled || picking;

  return (
    <View
      layout={{ ...fieldBoxLayout(), justifyContent: "space-between" }}
      style={{ ...fieldBoxStyle(), opacity: inactive ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <View layout={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
        <SilverIcon name="calendar-outline" size={18} color={palette.verdigrisLt} />
        <AppText
          fontSize={16}
          lineHeight={22}
          color={valid ? palette.ink : palette.inkFaint}
          numberOfLines={1}
          layout={{ flex: 1, marginLeft: 10 }}
        >
          {display}
        </AppText>
      </View>
      <SilverIcon name="chevron-down" size={18} color={palette.inkFaint} />
    </View>
  );
}

function ClearDateButton({ disabled, onClear }: { disabled: boolean; onClear: () => void }) {
  const latest = useRef({ onClear, disabled });
  latest.current = { onClear, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onClear();
    };
    return recognizer;
  }, []);

  // Mobile's hitSlop 10 around the underlined "Clear": invisible padding
  // to a 44-tall touch target, margin-compensated so the label row keeps
  // mobile's height.
  return (
    <View
      layout={{
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: 10,
        paddingVertical: 14,
        marginHorizontal: -10,
        marginVertical: -14,
      }}
      gestureRecognizers={[tap]}
    >
      <AppText fontSize={13} lineHeight={16} color={palette.ink}>
        Clear
      </AppText>
    </View>
  );
}

function FolderChip({
  label,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const latest = useRef({ onSelect, disabled });
  latest.current = { onSelect, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onSelect();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{ minHeight: 44, justifyContent: "center", borderWidth: 1, paddingHorizontal: 16 }}
      style={{
        borderColor: selected ? palette.gold : palette.verdigrisDeep,
        background: selected ? palette.verdigrisDeep : "transparent",
        cornerRadius: 999,
        opacity: disabled ? 0.5 : 1,
      }}
      gestureRecognizers={[tap]}
    >
      <AppText fontSize={14} lineHeight={20} color={selected ? palette.inkBright : palette.ink}>
        {label}
      </AppText>
    </View>
  );
}

function SourcesHeader({
  summary,
  invalid,
  open,
  disabled,
  onToggle,
}: {
  summary: string;
  invalid: boolean;
  open: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const latest = useRef({ onToggle, disabled });
  latest.current = { onToggle, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onToggle();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}
      gestureRecognizers={[tap]}
    >
      <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.inkBright}>
        Sources
      </AppText>
      <AppText
        fontSize={13}
        lineHeight={18}
        color={invalid ? palette.ember : palette.inkSoft}
        numberOfLines={1}
        textAlign="end"
        layout={{ flex: 1 }}
      >
        {invalid ? "An amount is missing" : summary}
      </AppText>
      <SilverIcon name={open ? "chevron-up" : "chevron-down"} size={16} color={palette.inkSoft} />
    </View>
  );
}

function AddSourceLink({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onPress();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 8 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name="add-circle-outline" size={20} color={palette.verdigrisLt} />
      <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt}>
        {label}
      </AppText>
    </View>
  );
}

function AddNoteLink({ disabled, onPress }: { disabled: boolean; onPress: () => void }) {
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onPress();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start" }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name="create-outline" size={18} color={palette.inkSoft} />
      <AppText fontSize={14} lineHeight={20} color={palette.inkSoft}>
        Add a note
      </AppText>
    </View>
  );
}

/**
 * One picked source, always editable in two short lines:
 *   name · free · remove
 *   [RM amount        ] [Fixed | What's left]
 * No expand/collapse, no separate label or helper paragraph.
 */
function PickedSource({
  option,
  pick,
  onChange,
  onRemove,
  formatRM,
  disabled,
}: {
  option: GoalSourceOption | undefined;
  pick: Pick;
  onChange: (patch: Partial<Pick>) => void;
  onRemove: () => void;
  formatRM: FormatRM;
  disabled: boolean;
}) {
  const amount = parseAmount(pick.amount);
  const free = option?.free ?? 0;
  const isRest = pick.mode === "rest";
  const overFree = !isRest && amount > free + 0.005;
  const title = option ? sourceName(option) : "Removed allocation";

  return (
    <View>
      <View layout={{ paddingBottom: 12, paddingTop: 8 }}>
        <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} layout={{ flex: 1 }}>
            {title}
          </AppText>
          <AppText fontSize={12} lineHeight={16} color={overFree ? palette.ember : palette.inkSoft}>
            {overFree ? `Only ${formatRM(free)} free` : `${formatRM(free)} free`}
          </AppText>
          <RemoveSourceButton title={title} disabled={disabled} onRemove={onRemove} />
        </View>

        <View layout={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 6 }}>
          {isRest ? (
            <View
              layout={{ minHeight: 44, flex: 1, flexDirection: "row", alignItems: "center", borderWidth: 1, paddingHorizontal: 12 }}
              style={{ background: palette.groundHi, borderColor: palette.verdigrisDeep, cornerRadius: 12 }}
            >
              <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1}>
                ≈ {formatRM(free)} now
              </AppText>
            </View>
          ) : (
            <View
              layout={{ minHeight: 44, flex: 1, flexDirection: "row", alignItems: "center", borderWidth: 1, paddingHorizontal: 12 }}
              style={{
                background: palette.groundHi,
                borderColor: overFree ? palette.ember : palette.verdigrisDeep,
                cornerRadius: 12,
              }}
            >
              <AppText fontSize={15} lineHeight={20} color={palette.inkSoft} layout={{ marginRight: 6 }}>
                RM
              </AppText>
              <MoneyInput
                placeholder="0.00"
                value={pick.amount}
                onChangeText={(v) => onChange({ amount: v })}
                editable={!disabled}
                layout={{ flex: 1 }}
              />
            </View>
          )}
          <ModeToggle mode={pick.mode} disabled={disabled} onChange={(mode) => onChange({ mode })} />
        </View>
      </View>
      <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
    </View>
  );
}

function RemoveSourceButton({
  title,
  disabled,
  onRemove,
}: {
  title: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  void title;
  const latest = useRef({ onRemove, disabled });
  latest.current = { onRemove, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      latest.current.onRemove();
    };
    return recognizer;
  }, []);

  // Mobile's 32px button with hitSlop 8: a 44px touch target, margin-
  // compensated so the icon keeps its place at the row's right edge.
  return (
    <View
      layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -6 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name="close-circle-outline" size={20} color={palette.inkSoft} />
    </View>
  );
}

const MODE_LABEL: Record<Pick["mode"], string> = { amount: "Fixed", rest: "What's left" };

/** Two-segment switch: reserve a fixed amount, or whatever is left in the allocation. */
function ModeToggle({
  mode,
  disabled,
  onChange,
}: {
  mode: Pick["mode"];
  disabled: boolean;
  onChange: (m: Pick["mode"]) => void;
}) {
  return (
    <View
      layout={{ flexDirection: "row", borderWidth: 1, padding: 2 }}
      style={{ borderColor: palette.verdigrisDeep, cornerRadius: 12 }}
    >
      {(["amount", "rest"] as const).map((m) => (
        <ModeSegment
          key={m}
          label={MODE_LABEL[m]}
          selected={mode === m}
          disabled={disabled}
          onSelect={() => onChange(m)}
        />
      ))}
    </View>
  );
}

function ModeSegment({
  label,
  selected,
  disabled,
  onSelect,
}: {
  label: string;
  selected: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const latest = useRef({ onSelect, disabled, selected });
  latest.current = { onSelect, disabled, selected };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled || latest.current.selected) return;
      haptic.select();
      latest.current.onSelect();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{
        minHeight: 44,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 10,
      }}
      style={{
        background: selected ? palette.verdigrisDeep : "transparent",
        cornerRadius: 10,
        opacity: disabled ? 0.5 : 1,
      }}
      gestureRecognizers={[tap]}
    >
      <AppText
        fontWeight={selected ? "semibold" : "regular"}
        fontSize={13}
        lineHeight={18}
        color={selected ? palette.inkBright : palette.inkSoft}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

/** Every allocation that can back the goal, grouped by account, searchable when long. */
function SourcePicker({
  options,
  hasAccounts,
  onPick,
  formatRM,
}: {
  options: GoalSourceOption[];
  /** Accounts exist, so an empty list means every one is already picked. */
  hasAccounts: boolean;
  onPick: (o: GoalSourceOption) => void;
  formatRM: FormatRM;
}) {
  const [query, setQuery] = useState("");
  const [searchKey, setSearchKey] = useState(0);
  const q = query.trim().toLowerCase();
  const filtered = q
    ? options.filter((o) => `${o.account_name} ${o.label} ${o.category}`.toLowerCase().includes(q))
    : options;

  const groups = new Map<number, GoalSourceOption[]>();
  for (const o of filtered) groups.set(o.account_id, [...(groups.get(o.account_id) ?? []), o]);

  return (
    <View layout={{ flex: 1 }}>
      {options.length >= SEARCH_THRESHOLD ? (
        <View
          layout={{ ...fieldBoxLayout(), minHeight: 44, marginBottom: 8 }}
          style={fieldBoxStyle()}
        >
          <SilverIcon name="search" size={18} color={palette.inkSoft} />
          <TextInput
            key={`search-${searchKey}`}
            defaultValue=""
            placeholder="Search accounts"
            layout={{ flex: 1, marginLeft: 8 }}
            onTextChanged={(change) => setQuery(change.text)}
          />
          {query ? (
            <ClearSearchButton
              onClear={() => {
                setQuery("");
                // The search input is uncontrolled in nitro, so remount
                // it to clear the shown text.
                setSearchKey((k) => k + 1);
              }}
            />
          ) : null}
        </View>
      ) : null}

      <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
        <ScrollViewContent>
          {options.length === 0 ? (
            <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ paddingVertical: 8 }}>
              {hasAccounts
                ? "Every account is already a source for this goal."
                : "No accounts yet. Add one on the Home page, then reserve money from it here."}
            </AppText>
          ) : filtered.length === 0 ? (
            <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ paddingVertical: 8 }}>
              No account matches “{query.trim()}”.
            </AppText>
          ) : (
            [...groups.values()].map((list, gi) => (
              <View key={list[0].account_id} layout={gi === 0 ? undefined : { marginTop: 12 }}>
                <AppText fontWeight="semibold" fontSize={13} lineHeight={16} color={palette.inkSoft} layout={{ marginBottom: 2 }}>
                  {list[0].account_name}
                </AppText>
                {list.map((o, i) => {
                  // Nothing to reserve from: an empty allocation, or one other goals already hold in full.
                  const empty = o.value <= 0.005;
                  const full = !empty && o.free <= 0.005;
                  const unavailable = empty || full;
                  return (
                    <View key={o.allocation_id}>
                      {i > 0 ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
                      <PickerRow
                        option={o}
                        empty={empty}
                        full={full}
                        unavailable={unavailable}
                        formatRM={formatRM}
                        onPick={() => onPick(o)}
                      />
                    </View>
                  );
                })}
              </View>
            ))
          )}
        </ScrollViewContent>
      </ScrollView>
    </View>
  );
}

function ClearSearchButton({ onClear }: { onClear: () => void }) {
  const latest = useRef({ onClear });
  latest.current = { onClear };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current.onClear();
    return recognizer;
  }, []);

  // Invisible padding to a 44-wide target at the field's right edge
  // (mobile's hitSlop 10 around the clear icon).
  return (
    <View
      layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -16 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name="close-circle" size={18} color={palette.inkSoft} />
    </View>
  );
}

function PickerRow({
  option: o,
  empty,
  full,
  unavailable,
  formatRM,
  onPick,
}: {
  option: GoalSourceOption;
  empty: boolean;
  full: boolean;
  unavailable: boolean;
  formatRM: FormatRM;
  onPick: () => void;
}) {
  const latest = useRef({ onPick, unavailable });
  latest.current = { onPick, unavailable };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.unavailable) return;
      latest.current.onPick();
    };
    return recognizer;
  }, []);

  return (
    <View
      layout={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12 }}
      style={{ opacity: unavailable ? 0.5 : 1 }}
      gestureRecognizers={[tap]}
    >
      <View layout={{ flex: 1 }}>
        <AppText fontWeight="medium" fontSize={15} lineHeight={20} color={palette.ink} numberOfLines={1}>
          {o.label || o.account_name}
        </AppText>
        <AppText fontSize={12} lineHeight={16} color={palette.inkSoft}>
          {o.category.charAt(0) + o.category.slice(1).toLowerCase()} · {formatRM(o.value)} total
        </AppText>
      </View>
      <AppText
        fontWeight="semibold"
        fontSize={14}
        lineHeight={20}
        color={unavailable ? palette.inkSoft : palette.ink}
      >
        {empty ? "Empty" : full ? "Fully reserved" : `${formatRM(o.free)} free`}
      </AppText>
      {/* Same width either way, so the amounts stay in one column. */}
      {unavailable ? (
        <View layout={{ width: 18 }} />
      ) : (
        <SilverIcon name="add" size={18} color={palette.verdigrisLt} />
      )}
    </View>
  );
}
