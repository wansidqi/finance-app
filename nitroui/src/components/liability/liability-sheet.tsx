import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ScrollView, ScrollViewContent, TapGestureRecognizer, TextInput, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { LiabilityInterface } from "../../interface/liability";
import { useCreateLiability, useDeleteLiability, useUpdateLiabilityById } from "../../services/liability";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AppText } from "../silver/app-text";
import { DateField } from "../silver/date-field";
import { errorText, fieldBoxLayout, fieldBoxStyle, fieldLabelText } from "../silver/field-styles";
import { MoneyInput } from "../silver/money-input";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SwitchRow } from "../silver/switch-row";

// Pixel port of mobile/components/liability/add-liability.tsx: the
// Debt/Commitment kind cards first (they decide which fields follow),
// then Name, Total balance (debts only), Monthly payment, and the
// payment-reminder switch with its due date, all in the shared field look
// inside a fill sheet with the primary action pinned in the footer.
//
// Nitro adaptations:
// - Edit mode (mobile's sheet is create-only; editing lives on the detail
//   screen there): the same form seeded from the liability, plus the
//   full-width danger Delete at the end, confirmed via ConfirmDeleteModal.
// - The due date uses the shared DateField over the native app-datepicker
//   module; its YYYY-MM-DD validation below is unchanged.
// - Inline errors (mobile disables the footer save instead) and a save
//   that stays disabled while any field is invalid.
// - The seeded amounts in the editable money fields stay visible under
//   hide-amounts, as in mobile (only displayed stored amounts elsewhere
//   are masked).

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When set, the sheet edits this liability instead of creating a new one. */
  liability?: LiabilityInterface | null;
  onSaved?: () => void;
  /** Quick-add mode: the parent popup supplies the scrim/drag (mobile parity). */
  embedded?: boolean;
  /** Rendered under the sheet title (the quick-add mode switcher). */
  switcher?: ReactNode;
  /** Kind a new obligation starts as (quick-add commitment mode opens on Commitment). */
  initialKind?: Kind;
  /** Fill-mode sheet height override (quick-add popup: one shared height for every mode). */
  heightOverride?: number;
};

type Kind = "debt" | "commitment";

const KINDS: { value: Kind; title: string; description: string }[] = [
  { value: "debt", title: "Debt", description: "Has an end date, like a loan or card" },
  { value: "commitment", title: "Commitment", description: "Open-ended, like rent or takaful" },
];

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const [y, m, day] = s.split("-").map(Number);
  return d.getFullYear() === y && d.getMonth() + 1 === m && d.getDate() === day;
}

export function LiabilitySheet({ visible, onClose, liability, onSaved, embedded, switcher, initialKind, heightOverride }: Props) {
  const isEditing = !!liability;
  const { error, isVisible, hideError, showError: showErrorModal } = useErrorModal();
  const createMutation = useCreateLiability();
  const updateMutation = useUpdateLiabilityById(liability?.id ?? 0);
  const deleteMutation = useDeleteLiability(liability?.id ?? 0);

  const [name, setName] = useState("");
  const [category, setCategory] = useState<Kind>("debt");
  const [totalBalance, setTotalBalance] = useState("");
  const [monthlyPayment, setMonthlyPayment] = useState("");
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [dueDate, setDueDate] = useState("");
  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState({ name: false, totalBalance: false, monthlyPayment: false, dueDate: false });
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(liability?.name ?? "");
    setCategory(
      liability
        ? liability.category?.toString().toLowerCase() === "commitment"
          ? "commitment"
          : "debt"
        : (initialKind ?? "debt"),
    );
    setTotalBalance(
      liability?.total_balance != null ? toAmountText(liability.total_balance) : "",
    );
    // No monthly payment set (0): leave the field blank so it keeps following
    // the total balance instead of freezing the derived amount on save. A
    // debt's stored monthly larger than the balance left is capped in the seed
    // so the field never displays an amount that would overpay.
    const seedBalance = liability?.total_balance ?? 0;
    const rawMonthly = liability?.monthly_payment ?? 0;
    const seededMonthly =
      liability != null &&
      String(liability.category ?? "").toLowerCase() !== "commitment" &&
      seedBalance > 0 &&
      rawMonthly > seedBalance
        ? seedBalance
        : rawMonthly;
    setMonthlyPayment(seededMonthly > 0 ? toAmountText(seededMonthly) : "");
    const existingDue = liability?.reminder_due_date
      ? String(liability.reminder_due_date).slice(0, 10)
      : "";
    setReminderEnabled(!!existingDue);
    setDueDate(existingDue);
    setAttempted(false);
    setTouched({ name: false, totalBalance: false, monthlyPayment: false, dueDate: false });
    setConfirmingDelete(false);
    setSeedKey((k) => k + 1);
  }, [visible, liability, initialKind]);

  const balanceNum = totalBalance.trim() === "" ? null : Number(totalBalance);
  const monthlyNum = monthlyPayment.trim() === "" ? 0 : Number(monthlyPayment);
  const errors = {
    name: name.trim() ? null : "Name is required",
    totalBalance:
      category === "debt" && (balanceNum == null || !(balanceNum > 0))
        ? "Total balance is required for a debt"
        : balanceNum != null && !Number.isFinite(balanceNum)
          ? "Enter a valid amount"
          : null,
    monthlyPayment: !Number.isFinite(monthlyNum) || monthlyNum < 0 ? "Enter a valid amount" : null,
    dueDate:
      reminderEnabled && !isValidIsoDate(dueDate.trim())
        ? "Enter the due date as YYYY-MM-DD"
        : null,
  };
  const isComplete = !errors.name && !errors.totalBalance && !errors.monthlyPayment && !errors.dueDate;

  const showError = (err: unknown) => {
    haptic.error();
    showErrorModal(err);
  };

  const handleSave = async () => {
    setAttempted(true);
    if (!isComplete) return;
    setBusy(true);
    // No monthly payment entered: store 0 (unset), which follows the total
    // balance — never persist the derived amount as an explicit monthly payment.
    let monthlyToSave = monthlyNum > 0 ? monthlyNum : 0;
    // Product rule: a debt's monthly payment can never exceed the balance left.
    // Blank/unset (0) is preserved; only an entered excess is capped to balance.
    if (category === "debt" && balanceNum != null && balanceNum > 0 && monthlyToSave > balanceNum) {
      monthlyToSave = balanceNum;
    }
    const data: Partial<LiabilityInterface> = {
      name: name.trim(),
      category,
      total_balance: balanceNum,
      monthly_payment: monthlyToSave,
      // Create: omit when the reminder is off (no reminder row). Edit: null
      // clears an existing reminder, a date sets/reschedules it.
      reminder_due_date: reminderEnabled
        ? dueDate.trim()
        : liability
          ? null
          : undefined,
    };
    try {
      if (liability) {
        await updateMutation.mutateAsync({ id: liability.id, data });
      } else {
        await createMutation.mutateAsync(data);
      }
      haptic.success();
      onSaved?.();
      onClose();
    } catch (err) {
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!liability) return;
    setDeleting(true);
    try {
      // useDeleteLiability's onSuccess invalidates the liability queries and
      // pops back (nav.back(), mobile parity); this sheet's delete is only
      // reachable from the detail screen, so the pop lands on the list.
      await deleteMutation.mutateAsync();
      haptic.success();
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
      <SheetHost visible={visible} onClose={onClose} embedded={embedded}>
        <Sheet
          fill
          heightOverride={heightOverride}
          title={isEditing ? "Edit obligation" : "Add debt or commitment"}
          subtitle="What you owe, and what you pay each month"
          onClose={onClose}
          header={switcher}
          footer={
            <SilverButton
              label={isEditing ? "Save changes" : "Add obligation"}
              variant="primary"
              full
              loading={busy}
              disabled={!isComplete || busy}
              onPress={handleSave}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 4 }}>
              {/* Kind first: it decides which fields follow. Each option says what it means. */}
              <View layout={{ marginBottom: 20 }}>
                <AppText {...fieldLabelText()}>Type</AppText>
                <View layout={{ flexDirection: "row", gap: 8 }}>
                  {KINDS.map((kind) => (
                    <KindCard
                      key={kind.value}
                      title={kind.title}
                      description={kind.description}
                      selected={category === kind.value}
                      disabled={busy}
                      onSelect={() => {
                        haptic.select();
                        setCategory(kind.value);
                      }}
                    />
                  ))}
                </View>
              </View>

              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Name</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`name-${seedKey}`}
                    defaultValue={name}
                    placeholder="e.g., Car loan, Credit card"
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
              </View>

              {category === "debt" ? (
                <View layout={{ marginBottom: 16 }}>
                  <AppText {...fieldLabelText()}>Total balance</AppText>
                  <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                    <AppText fontSize={16} lineHeight={22} color={palette.inkSoft} layout={{ marginRight: 8 }}>
                      RM
                    </AppText>
                    <MoneyInput
                      placeholder="0.00"
                      value={totalBalance}
                      onChangeText={(v) => {
                        setTotalBalance(v);
                        setTouched((t) => ({ ...t, totalBalance: true }));
                      }}
                      editable={!busy}
                      layout={{ flex: 1 }}
                    />
                  </View>
                  {attempted || touched.totalBalance ? (
                    errors.totalBalance ? (
                      <AppText {...errorText()}>{errors.totalBalance}</AppText>
                    ) : null
                  ) : null}
                </View>
              ) : null}

              <View layout={{ marginBottom: 20 }}>
                <AppText {...fieldLabelText()}>Monthly payment</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <AppText fontSize={16} lineHeight={22} color={palette.inkSoft} layout={{ marginRight: 8 }}>
                    RM
                  </AppText>
                  <MoneyInput
                    placeholder={category === "debt" ? "Follows total balance" : "0.00"}
                    value={monthlyPayment}
                    onChangeText={(v) => {
                      setMonthlyPayment(v);
                      setTouched((t) => ({ ...t, monthlyPayment: true }));
                    }}
                    editable={!busy}
                    layout={{ flex: 1 }}
                  />
                </View>
                {attempted || touched.monthlyPayment ? (
                  errors.monthlyPayment ? (
                    <AppText {...errorText()}>{errors.monthlyPayment}</AppText>
                  ) : null
                ) : null}
              </View>

              <SwitchRow
                title="Payment reminder"
                description="Be reminded when a payment is due"
                value={reminderEnabled}
                onValueChange={(v) => {
                  haptic.select();
                  setReminderEnabled(v);
                }}
                disabled={busy}
              />
              {reminderEnabled ? (
                <View layout={{ marginTop: 12 }}>
                  <DateField
                    label="Due date"
                    value={dueDate}
                    onChange={(iso) => {
                      setDueDate(iso);
                      setTouched((t) => ({ ...t, dueDate: true }));
                    }}
                    disabled={busy}
                  />
                  {attempted || touched.dueDate ? (
                    errors.dueDate ? (
                      <AppText {...errorText()}>{errors.dueDate}</AppText>
                    ) : null
                  ) : null}
                </View>
              ) : null}

              {isEditing ? (
                <View layout={{ marginTop: 16 }}>
                  <SilverButton
                    label="Delete obligation"
                    variant="danger"
                    full
                    disabled={busy || deleting}
                    onPress={() => setConfirmingDelete(true)}
                  />
                </View>
              ) : null}
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        visible={confirmingDelete}
        title="Delete this obligation?"
        description={`“${liability?.name ?? ""}” will be removed from your commitments. This cannot be undone.`}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
    </>
  );
}

function KindCard({
  title,
  description,
  selected,
  disabled,
  onSelect,
}: {
  title: string;
  description: string;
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
      layout={{
        minHeight: 72,
        flex: 1,
        justifyContent: "center",
        borderWidth: 1,
        paddingHorizontal: 14,
        paddingVertical: 10,
      }}
      style={{
        borderColor: selected ? palette.verdigrisLt : palette.verdigrisDeep,
        background: selected ? palette.verdigrisDeep : "transparent",
        cornerRadius: 16,
        opacity: disabled ? 0.5 : 1,
      }}
      gestureRecognizers={[tap]}
    >
      <AppText
        fontWeight={selected ? "semibold" : "medium"}
        fontSize={15}
        lineHeight={20}
        color={selected ? palette.inkBright : palette.ink}
      >
        {title}
      </AppText>
      <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ marginTop: 2 }}>
        {description}
      </AppText>
    </View>
  );
}
