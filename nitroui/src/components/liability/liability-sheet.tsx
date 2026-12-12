import { useEffect, useState } from "react";
import { ScrollView, ScrollViewContent, Text, TextInput, View } from "nitro-ui-renderer";
import { ConfirmDeleteModal } from "../modal/confirm-delete-modal";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { Dropdown } from "../silver/dropdown";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { MoneyInput } from "../silver/money-input";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { SwitchRow } from "../silver/switch-row";
import { palette } from "../../constants/palette";
import type { LiabilityInterface } from "../../interface/liability";
import { createLiability, deleteLiability, updateLiability } from "../../local/liability-service";

// Port of mobile/components/liability/add-liability.tsx, extended with edit.
// Fields vs mobile: name, type (Debt/Commitment), total balance, monthly
// payment, and the payment-reminder switch with its due date. Mobile has no
// note or start-date field on this form, so none is added. The due date is a
// YYYY-MM-DD text field (validated) instead of mobile's native date picker.
// TODO: native date picker for the reminder due date.

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When set, the sheet edits this liability instead of creating a new one. */
  liability?: LiabilityInterface | null;
  onSaved?: () => void;
};

type Kind = "debt" | "commitment";

const KIND_OPTIONS: { value: Kind; label: string }[] = [
  { value: "debt", label: "Debt" },
  { value: "commitment", label: "Commitment" },
];

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const [y, m, day] = s.split("-").map(Number);
  return d.getFullYear() === y && d.getMonth() + 1 === m && d.getDate() === day;
}

export function LiabilitySheet({ visible, onClose, liability, onSaved }: Props) {
  const isEditing = !!liability;
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [name, setName] = useState("");
  const [category, setCategory] = useState<Kind>("debt");
  const [totalBalance, setTotalBalance] = useState("");
  const [monthlyPayment, setMonthlyPayment] = useState("");
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [dueDate, setDueDate] = useState("");
  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(liability?.name ?? "");
    setCategory(
      liability?.category?.toString().toLowerCase() === "commitment" ? "commitment" : "debt",
    );
    setTotalBalance(
      liability?.total_balance != null ? toAmountText(liability.total_balance) : "",
    );
    setMonthlyPayment(
      liability?.monthly_payment != null && liability.monthly_payment !== 0
        ? toAmountText(liability.monthly_payment)
        : "",
    );
    const existingDue = liability?.reminder_due_date
      ? String(liability.reminder_due_date).slice(0, 10)
      : "";
    setReminderEnabled(!!existingDue);
    setDueDate(existingDue);
    setAttempted(false);
    setConfirmingDelete(false);
    setSeedKey((k) => k + 1);
  }, [visible, liability]);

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

  const handleSave = async () => {
    setAttempted(true);
    if (errors.name || errors.totalBalance || errors.monthlyPayment || errors.dueDate) return;
    setBusy(true);
    const data: Partial<LiabilityInterface> = {
      name: name.trim(),
      category,
      total_balance: balanceNum,
      monthly_payment: monthlyNum,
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
        await updateLiability(liability.id, data);
      } else {
        await createLiability(data);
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
    if (!liability) return;
    setDeleting(true);
    try {
      await deleteLiability(liability.id);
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
          title={isEditing ? "Edit obligation" : "Add debt or commitment"}
          subtitle="What you owe, and what you pay each month"
          onClose={onClose}
          footer={
            <SilverButton
              label={busy ? "Saving…" : isEditing ? "Save changes" : "Add obligation"}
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
                <Text {...fieldLabelText()}>Name</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`name-${seedKey}`}
                    defaultValue={name}
                    placeholder="e.g., Car loan, Credit card"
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

              <Dropdown
                label="Type"
                value={category}
                options={KIND_OPTIONS}
                onChange={(v) => setCategory(v)}
                resetKey={seedKey}
              />

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Total balance</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </Text>
                  <MoneyInput
                    placeholder="0.00"
                    value={totalBalance}
                    onChangeText={setTotalBalance}
                    editable={!busy}
                    layout={{ flex: 1 }}
                  />
                </View>
                {attempted && errors.totalBalance ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.totalBalance}
                  </Text>
                ) : category === "commitment" ? (
                  <Text {...hintText()}>Optional for a commitment; required for a debt.</Text>
                ) : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <Text {...fieldLabelText()}>Monthly payment</Text>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <Text color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </Text>
                  <MoneyInput
                    placeholder="0.00"
                    value={monthlyPayment}
                    onChangeText={setMonthlyPayment}
                    editable={!busy}
                    layout={{ flex: 1 }}
                  />
                </View>
                {attempted && errors.monthlyPayment ? (
                  <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.monthlyPayment}
                  </Text>
                ) : null}
              </View>

              <SwitchRow
                title="Payment reminder"
                description="Be reminded when a payment is due"
                value={reminderEnabled}
                onValueChange={setReminderEnabled}
                disabled={busy}
              />
              {reminderEnabled ? (
                <View layout={{ marginTop: 12, marginBottom: 16 }}>
                  <Text {...fieldLabelText()}>Due date (YYYY-MM-DD)</Text>
                  <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                    <TextInput
                      key={`due-${seedKey}`}
                      defaultValue={dueDate}
                      placeholder="2026-01-15"
                      isUserInteractionEnabled={!busy}
                      layout={{ flex: 1 }}
                      onTextChanged={(change) => setDueDate(change.text)}
                    />
                  </View>
                  {attempted && errors.dueDate ? (
                    <Text color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                      {errors.dueDate}
                    </Text>
                  ) : (
                    <Text {...hintText()}>TODO: native date picker.</Text>
                  )}
                </View>
              ) : null}

              {isEditing ? (
                <SilverButton
                  label="Delete obligation"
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
        title="Delete this obligation?"
        description={`“${liability?.name ?? ""}” will be removed from your commitments. This cannot be undone.`}
        onCancel={() => setConfirmingDelete(false)}
        onConfirm={handleDelete}
        isLoading={deleting}
      />
    </>
  );
}
