import { useEffect, useState } from "react";
import { useAtomValue } from "jotai";
import { ScrollView, ScrollViewContent, TextInput, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { ZakatTrackerDto } from "../../interface/zakat";
import { round2 } from "../../local/money";
import { useUpdateZakatTracker } from "../../services/zakat";
import { hideAmountsAtom } from "../../state/privacy.state";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AppText } from "../silver/app-text";
import { DateField } from "../silver/date-field";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "../silver/field-styles";
import { MoneyInput } from "../silver/money-input";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";

// "Pay zakat" sheet for one category: amount paid (defaults to the amount
// due), paid date (defaults to today) and an optional note. The tracker API
// (UpdateZakatTrackerRequest) only records category/status/last_paid_date,
// so the amount is validated here and the note collected, but only the paid
// date is persisted — there is no amount/note column on the tracker yet.

/** Local YYYY-MM-DD for today (DateField's canonical form). */
export function todayIsoDate(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function isValidIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00`);
  if (Number.isNaN(d.getTime())) return false;
  const [y, m, day] = s.split("-").map(Number);
  return d.getFullYear() === y && d.getMonth() + 1 === m && d.getDate() === day;
}

type Props = {
  visible: boolean;
  /** Category being paid; null when the sheet is closed. */
  category: ZakatTrackerDto | null;
  categoryLabel: string;
  onClose: () => void;
  /** Called after a successful save so the parent can reload the list. */
  onPaid: () => void;
};

export function PayZakatSheet({ visible, category, categoryLabel, onClose, onPaid }: Props) {
  const { mutateAsync: updateTracker } = useUpdateZakatTracker();
  const hideAmounts = useAtomValue(hideAmountsAtom);
  const { error, isVisible, hideError, showError } = useErrorModal();
  const [amount, setAmount] = useState("");
  const [paidDate, setPaidDate] = useState(todayIsoDate());
  const [note, setNote] = useState("");
  const [seedKey, setSeedKey] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible || !category) return;
    // Hide-amounts: don't seed the stored due figure into the input (that
    // would reveal it); the user types the amount instead. Amounts typed
    // here stay editable/visible as entered.
    setAmount(hideAmounts ? "" : round2(category.zakat_due).toFixed(2));
    setPaidDate(todayIsoDate());
    setNote("");
    setAttempted(false);
    setSeedKey((k) => k + 1);
  }, [visible, category]);

  const amountNum = amount.trim() === "" ? null : Number(amount);
  const errors = {
    amount:
      amountNum == null || !Number.isFinite(amountNum) || !(amountNum > 0)
        ? "Enter an amount greater than zero"
        : null,
    paidDate: isValidIsoDate(paidDate.trim()) ? null : "Enter the paid date as YYYY-MM-DD",
  };

  const handleSave = async () => {
    if (!category) return;
    setAttempted(true);
    if (errors.amount || errors.paidDate) return;
    setBusy(true);
    try {
      // Exact service signature: { category, last_paid_date?, status }.
      // Amount/note are not part of UpdateZakatTrackerRequest, so only the
      // paid date is sent (see file header).
      await updateTracker({
        category: category.category,
        status: "ACTIVE",
        last_paid_date: paidDate.trim(),
      });
      haptic.success();
      onPaid();
      onClose();
    } catch (err) {
      showError({ message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title={`Pay ${categoryLabel} zakat`}
          subtitle="Record this payment — the new haul is counted from the paid date."
          onClose={onClose}
          footer={
            <SilverButton
              label={busy ? "Recording" : "Record payment"}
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
                <AppText {...fieldLabelText()}>Amount paid</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <AppText color={palette.inkSoft} fontSize={16} lineHeight={22} layout={{ marginRight: 8 }}>
                    RM
                  </AppText>
                  <MoneyInput
                    placeholder="0.00"
                    value={amount}
                    onChangeText={setAmount}
                    editable={!busy}
                    layout={{ flex: 1 }}
                  />
                </View>
                {attempted && errors.amount ? (
                  <AppText color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.amount}
                  </AppText>
                ) : (
                  <AppText {...hintText()}>{hideAmounts ? "Amounts are hidden — enter the amount paid." : "Defaults to the amount due."}</AppText>
                )}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <DateField
                  label="Paid date"
                  value={paidDate}
                  onChange={setPaidDate}
                  placeholder="YYYY-MM-DD"
                  hint="Tap to choose the paid date."
                  disabled={busy}
                />
                {attempted && errors.paidDate ? (
                  <AppText color={palette.ember} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
                    {errors.paidDate}
                  </AppText>
                ) : null}
              </View>

              <View layout={{ marginBottom: 16 }}>
                <AppText {...fieldLabelText()}>Note (optional)</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`note-${seedKey}`}
                    defaultValue={note}
                    placeholder="e.g., Paid via bank transfer"
                    isUserInteractionEnabled={!busy}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setNote(change.text)}
                  />
                </View>
                <AppText {...hintText()}>For your reference only — the tracker records the paid date.</AppText>
              </View>
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  );
}
