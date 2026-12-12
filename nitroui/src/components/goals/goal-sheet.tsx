import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, ScrollViewContent, TapGestureRecognizer, Text, TextInput, View } from "nitro-ui-renderer";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { MoneyInput } from "../silver/money-input";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SilverIcon } from "../silver/silver-icon";
import { palette } from "../../constants/palette";
import type { GoalSourceInput, GoalSourceOption, GoalWithProgress } from "../../interface/goal";
import { createGoal, deleteGoal, getGoalSourceOptions, updateGoal } from "../../local/goal-service";
import { round2 } from "../../local/money";

// Pragmatic port of mobile/components/goals/goal-sheet.tsx.
// Included vs mobile: name, target amount, target date, folder, note, icon
// name, and source allocations. Skipped/simplified:
// - Target date is a validated YYYY-MM-DD text field, not mobile's native
//   date picker. TODO: native date picker.
// - Icon is an editable text row showing the current Ionicons glyph name
//   (mobile's GOAL_ICONS glyph picker is deferred: SilverIcon maps only a
//   few names). TODO: glyph picker.
// - Sources are a simple check-toggle list (mobile has a separate searchable
//   picker plus per-source fixed/"whatever's left" amount editing). Newly
//   ticked sources save with earmark_amount null ("whatever's left");
//   a source already on the goal keeps its existing earmark amount.
// - Mobile's complete/reopen and priority move controls are not here; a
//   completed goal simply edits its fields and keeps its sources untouched.

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When set, the sheet edits this goal instead of creating a new one. */
  goal?: GoalWithProgress | null;
  onSaved?: () => void;
};

const DEFAULT_ICON = "wallet-outline"; // mobile goal-icons GOAL_ICONS[0]

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const [y, m, day] = s.split("-").map(Number);
  return d.getFullYear() === y && d.getMonth() + 1 === m && d.getDate() === day;
}

function formatRM(value: number): string {
  const rounded = round2(Math.abs(value));
  const body = rounded.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `RM ${body}`;
}

export function GoalSheet({ visible, onClose, goal, onSaved }: Props) {
  const isEditing = !!goal;
  const isCompleted = goal?.status === "COMPLETED";
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [name, setName] = useState("");
  const [icon, setIcon] = useState(DEFAULT_ICON);
  const [target, setTarget] = useState("");
  const [targetDate, setTargetDate] = useState("");
  const [folder, setFolder] = useState("");
  const [note, setNote] = useState("");
  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [options, setOptions] = useState<GoalSourceOption[]>([]);
  const [optionsState, setOptionsState] = useState<"loading" | "ready" | "error">("loading");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  // Existing fixed reservations, preserved when a source stays ticked.
  const existingEarmarks = useMemo(() => {
    const map = new Map<number, number | null>();
    for (const s of goal?.sources ?? []) map.set(s.allocation_id, s.earmark_amount);
    return map;
  }, [goal]);

  useEffect(() => {
    if (!visible) return;
    setName(goal?.name ?? "");
    setIcon(goal?.icon?.trim() ? goal.icon.trim() : DEFAULT_ICON);
    setTarget(goal ? toAmountText(goal.target_amount) : "");
    setTargetDate(goal?.target_date ? String(goal.target_date).slice(0, 10) : "");
    setFolder(goal?.folder ?? "");
    setNote(goal?.note ?? "");
    setSelected(new Set((goal?.sources ?? []).map((s) => s.allocation_id)));
    setAttempted(false);
    setConfirmingDelete(false);
    setSeedKey((k) => k + 1);
  }, [visible, goal]);

  useEffect(() => {
    if (!visible || isCompleted) return;
    let cancelled = false;
    setOptionsState("loading");
    getGoalSourceOptions(goal?.id)
      .then((opts) => {
        if (cancelled) return;
        setOptions(opts);
        setOptionsState("ready");
      })
      .catch(() => {
        if (!cancelled) setOptionsState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [visible, goal?.id, isCompleted]);

  const toggleSource = (id: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const targetNum = Number(target.replace(/,/g, ""));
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

  const handleSave = async () => {
    setAttempted(true);
    if (errors.name || errors.target || errors.targetDate) return;
    setBusy(true);
    const sources: GoalSourceInput[] = [...selected].map((allocation_id) => ({
      allocation_id,
      earmark_amount: existingEarmarks.get(allocation_id) ?? null,
    }));
    const fields = {
      name: name.trim(),
      icon: icon.trim() || null,
      target_amount: targetNum,
      target_date: targetDate.trim() || null,
      note: note.trim() || null,
      folder: folder.trim() || null,
    };
    try {
      if (goal) {
        await updateGoal(goal.id, isCompleted ? fields : { ...fields, sources });
      } else {
        await createGoal({ ...fields, sources });
      }
      onSaved?.();
      onClose();
    } catch (err) {
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!goal) return;
    setDeleting(true);
    try {
      await deleteGoal(goal.id);
      setConfirmingDelete(false);
      onSaved?.();
      onClose();
    } catch (err) {
      setConfirmingDelete(false);
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setDeleting(false);
    }
  };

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
              label={busy ? "Saving…" : isEditing ? "Save changes" : "Add goal"}
              variant="primary"
              full
              loading={busy}
              disabled={busy}
              onPress={handleSave}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Goal name</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`name-${seedKey}`}
                    defaultValue={name}
                    placeholder="Goal name, e.g. Wedding fund"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setName(change.text)}
                  />
                </View>
                {attempted && errors.name ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.name}
                  </Text>
                ) : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Icon</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <SilverIcon name={icon.trim() || DEFAULT_ICON} size={20} color={palette.verdigrisLt} />
                  <TextInput
                    key={`icon-${seedKey}`}
                    defaultValue={icon}
                    placeholder={DEFAULT_ICON}
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1, marginLeft: 10 }}
                    onTextChanged={(change) => setIcon(change.text)}
                  />
                </View>
                <Text {...hintText()}>
                  Glyph name from the mobile icon set. TODO: glyph picker (SilverIcon maps only a few names).
                </Text>
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Target</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </Text>
                  <MoneyInput
                    placeholder="0.00"
                    value={target}
                    onChangeText={setTarget}
                    editable={!busy}
                    layout={{ flex: 1 }}
                  />
                </View>
                {attempted && errors.target ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.target}
                  </Text>
                ) : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>By (optional, YYYY-MM-DD)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`date-${seedKey}`}
                    defaultValue={targetDate}
                    placeholder="2027-12-31"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setTargetDate(change.text)}
                  />
                </View>
                {attempted && errors.targetDate ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.targetDate}
                  </Text>
                ) : (
                  <Text {...hintText()}>Leave empty for no target date. TODO: native date picker.</Text>
                )}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Folder (optional)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`folder-${seedKey}`}
                    defaultValue={folder}
                    placeholder='e.g., "Family", "Long term"'
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setFolder(change.text)}
                  />
                </View>
              </View>

              {!isCompleted ? (
                <View layout={{ marginBottom: 16 }}>
                  <Text {...fieldLabelText()}>Sources</Text>
                  {optionsState === "loading" ? (
                    <Text color={palette.inkSoft} fontSize={13} lineHeight={18}>
                      Loading accounts…
                    </Text>
                  ) : optionsState === "error" ? (
                    <Text color={palette.ember} fontSize={13} lineHeight={18}>
                      Couldn’t load accounts as sources.
                    </Text>
                  ) : options.length === 0 ? (
                    <Text color={palette.inkSoft} fontSize={13} lineHeight={18}>
                      No accounts yet. Add one on the Home page, then reserve money from it here. Without a source the
                      goal stays at RM 0, and you can add one later.
                    </Text>
                  ) : (
                    <View>
                      {options.map((o, i) => (
                        <SourceRow
                          key={o.allocation_id}
                          option={o}
                          selected={selected.has(o.allocation_id)}
                          divider={i > 0}
                          disabled={!selected.has(o.allocation_id) && o.free <= 0.005}
                          onToggle={() => toggleSource(o.allocation_id)}
                        />
                      ))}
                    </View>
                  )}
                  <Text {...hintText()}>
                    Tick an account line to reserve from it. Ticked lines keep any amount already reserved; new ones
                    reserve whatever is left. Without a source the goal stays at RM 0.
                  </Text>
                </View>
              ) : null}

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Note (optional)</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`note-${seedKey}`}
                    defaultValue={note}
                    placeholder="Anything to remember about this goal"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setNote(change.text)}
                  />
                </View>
              </View>

              {isEditing ? (
                <SilverButton
                  label="Delete goal"
                  variant="danger"
                  full
                  disabled={busy || deleting}
                  onPress={() => setConfirmingDelete(true)}
                />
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

function SourceRow({
  option,
  selected,
  divider,
  disabled,
  onToggle,
}: {
  option: GoalSourceOption;
  selected: boolean;
  divider: boolean;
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

  const title =
    option.label && option.label !== option.account_name
      ? `${option.account_name} · ${option.label}`
      : option.account_name;
  const freeLabel = option.free <= 0.005 ? "Fully reserved" : `${formatRM(option.free)} free`;

  return (
    <>
      {divider ? (
        <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
      ) : null}
      <View
        layout={{ minHeight: 52, flexDirection: "row", alignItems: "center", paddingVertical: 8 }}
        style={{ opacity: disabled ? 0.45 : 1 }}
        gestureRecognizers={[tap]}
      >
        <View
          layout={{ width: 24, height: 24, alignItems: "center", justifyContent: "center", marginRight: 12, borderWidth: 1 }}
          style={{
            borderColor: selected ? palette.verdigrisLt : palette.verdigrisDeep,
            background: selected ? palette.verdigrisDeep : "transparent",
            cornerRadius: 7,
          }}
        >
          {selected ? <SilverIcon name="checkmark" size={14} color={palette.inkBright} /> : null}
        </View>
        <View layout={{ flex: 1 }}>
          <Text color={palette.ink} fontSize={15} lineHeight={20} numberOfLines={1} ellipsizeMode="tail">
            {title}
          </Text>
          <Text color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1}>
            {`${option.category} · ${formatRM(option.value)} total`}
          </Text>
        </View>
        <Text color={palette.inkSoft} fontSize={13} lineHeight={18} layout={{ marginLeft: 12 }}>
          {freeLabel}
        </Text>
      </View>
    </>
  );
}
