import { useEffect, useMemo, useState } from "react";
import { ScrollView, ScrollViewContent, View } from "nitro-ui-renderer";
import { haptic } from "../../constants/motion";
import { palette } from "../../constants/palette";
import type { LiabilityInterface } from "../../interface/liability";
import { round2 } from "../../local/money";
import { today } from "../../local/recurring-service";
import { useGetAllAllocations } from "../../services/asset";
import { usePayLiability } from "../../services/liability";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import { AppText } from "../silver/app-text";
import { DateField } from "../silver/date-field";
import { Dropdown, type DropdownOption } from "../silver/dropdown";
import { errorText } from "../silver/field-styles";
import { MoneyInput } from "../silver/money-input";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";

// Pay-now form, ported from mobile's inline make-payment flow
// (mobile/components/liability/index.tsx LiabilityListItem and
// mobile/app/liability/[id].tsx LiabilityCard) plus its PayFromDropdown
// (mobile/components/liability/pay-from.tsx): the account choice first
// (compact dropdown, label inside the field), then the amount box, 8
// apart. The sheet keeps the nitro fill + pinned-footer shape, so the
// inline "Pay Now" button becomes the footer action.
//
// Differences from mobile, per the nitro port conventions:
// - Account choices come from useGetAllAllocations() filtered to cash,
//   non-live-gold lines, one (default/payment) line per account — the same
//   rule transaction-sheet.tsx applies — instead of useLinkableAccounts().
//   The dropdown value is the account id (asset_id), which is what
//   payLiability's `assetId` takes; the service resolves the payment line.
// - The shared DateField (default today) and its YYYY-MM-DD validation are
//   kept, and the chosen day is forwarded as paidAt (usePayLiability accepts
//   the optional paidAt the local service already supports; mobile's pay
//   form has no date field, so this is a nitro-retained behaviour).
// - The amount box follows mobile's inline input look (min-height 48,
//   radius 12, ink-soft border on ground, padding 12/8) rather than the
//   raised sheet field, mirroring the mobile pay form exactly.
// - Errors surface via ErrorModal rendered after SheetHost (sibling order
//   paints it above the sheet scrim), as in liability-sheet.tsx. The
//   amount in the editable field stays visible under hide-amounts, as in
//   mobile; no other stored amount is displayed here.

type Props = {
  visible: boolean;
  liability: LiabilityInterface | null;
  onClose: () => void;
  onSaved?: () => void;
};

type Alloc = NonNullable<ReturnType<typeof useGetAllAllocations>["data"]>[number];

/** Dropdown value for "no account": the payment is recorded without moving any balance. */
const NO_ACCOUNT = "none";

const toAmountText = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

/** UTC-midnight ISO for a YYYY-MM-DD day, or null when not a real date (transaction-sheet's ymdToIso). */
function ymdToIso(ymd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const [, y, mo, d] = m;
  const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d)));
  if (
    date.getUTCFullYear() !== Number(y) ||
    date.getUTCMonth() !== Number(mo) - 1 ||
    date.getUTCDate() !== Number(d)
  ) {
    return null;
  }
  return date.toISOString();
}

export function PayNowSheet({ visible, liability, onClose, onSaved }: Props) {
  const { error, isVisible, hideError, showError } = useErrorModal();
  const allocationsQuery = useGetAllAllocations();
  const payMutation = usePayLiability(liability?.id ?? 0);
  const [amount, setAmount] = useState("");
  /** "" = nothing chosen yet (mirrors mobile's undefined); NO_ACCOUNT = deliberately none. */
  const [payFrom, setPayFrom] = useState("");
  const [dateText, setDateText] = useState(today());
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState({ amount: false, payFrom: false, date: false });
  const [busy, setBusy] = useState(false);
  const [seedKey, setSeedKey] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const monthly = liability?.monthly_payment ?? 0;
    const fallback = monthly > 0 ? monthly : liability?.total_balance ?? 0;
    setAmount(fallback > 0 ? toAmountText(round2(fallback)) : "");
    setPayFrom(liability?.pay_from_asset_id != null ? String(liability.pay_from_asset_id) : "");
    setDateText(today());
    setAttempted(false);
    setTouched({ amount: false, payFrom: false, date: false });
    setSeedKey((k) => k + 1);
  }, [visible, liability]);

  // Same choice set as the direct getAllAllocations() load: a failed fetch
  // degrades to no accounts (only the "No account" option), as before.
  const accounts = useMemo<Alloc[]>(() => allocationsQuery.data ?? [], [allocationsQuery.data]);

  // Cash, non-live-gold lines only: gold/stock/crypto are valued by quantity
  // and price, not moved by payments (transaction-sheet's cashLines rule).
  const cashLines = useMemo(
    () => accounts.filter((a) => a.category === "CASH" && !a.use_live_gold_price),
    [accounts],
  );
  const payFromOptions = useMemo<DropdownOption<string>[]>(() => {
    const assets = [...new Set(cashLines.map((a) => a.asset_id))];
    const choices = assets.flatMap((assetId) => {
      const lines = cashLines.filter((a) => a.asset_id === assetId);
      const line = lines.find((a) => a.is_default) ?? lines[0];
      if (!line) return [];
      const label = (line.label ?? "").trim();
      const named = label && label.toLowerCase() !== line.account_name.toLowerCase();
      const display = line.is_default
        ? line.account_name
        : `${line.account_name} · ${named ? label : "unnamed line"}`;
      return [{ value: String(assetId), label: display }];
    });
    return [{ value: NO_ACCOUNT, label: "No account (balance unchanged)" }, ...choices];
  }, [cashLines]);

  const amountNum = amount.trim() === "" ? null : Number(amount);
  const errors = {
    amount:
      amountNum == null || !Number.isFinite(amountNum) || amountNum <= 0
        ? "Enter an amount greater than zero"
        : null,
    payFrom: payFrom === "" ? "Choose where this payment comes from" : null,
    date: ymdToIso(dateText) == null ? "Enter the payment date as YYYY-MM-DD" : null,
  };
  const isComplete = !errors.amount && !errors.payFrom && !errors.date;

  const handlePay = async () => {
    if (!liability) return;
    setAttempted(true);
    if (!isComplete) return;
    if (amountNum == null) return;
    setBusy(true);
    try {
      // usePayLiability records the expense from the chosen account's
      // payment line (or none), logs the payment, and pays a debt's balance
      // down; its onSuccess invalidates the liabilities/transactions queries.
      await payMutation.mutateAsync({
        amount: round2(amountNum),
        assetId: payFrom === NO_ACCOUNT ? null : Number(payFrom),
        // Forward the DateField's chosen day (validated above) as the
        // payment date; the service stamps now only when omitted.
        paidAt: ymdToIso(dateText) ?? undefined,
      });
      haptic.success();
      onSaved?.();
      onClose();
    } catch (err) {
      haptic.error();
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
          title="Pay now"
          subtitle={liability ? liability.name : undefined}
          onClose={onClose}
          footer={
            <SilverButton
              label="Pay Now"
              variant="primary"
              full
              loading={busy}
              disabled={!isComplete || busy}
              onPress={handlePay}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <View layout={{ gap: 8 }}>
                <View>
                  <Dropdown
                    label="Pay from"
                    value={payFrom}
                    options={payFromOptions}
                    onChange={(v) => {
                      setPayFrom(v);
                      setTouched((t) => ({ ...t, payFrom: true }));
                    }}
                    placeholder="Select account"
                    compact
                    resetKey={seedKey}
                    disabled={busy}
                  />
                  {attempted || touched.payFrom ? (
                    errors.payFrom ? (
                      <AppText {...errorText()}>{errors.payFrom}</AppText>
                    ) : null
                  ) : null}
                </View>

                <View>
                  <View
                    layout={{
                      minHeight: 48,
                      flexDirection: "row",
                      alignItems: "center",
                      borderWidth: 1,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                    }}
                    style={{
                      background: palette.ground,
                      borderColor: palette.inkSoft,
                      cornerRadius: 12,
                      opacity: busy ? 0.5 : 1,
                    }}
                  >
                    <MoneyInput
                      placeholder="Amount (RM)"
                      value={amount}
                      onChangeText={(v) => {
                        setAmount(v);
                        setTouched((t) => ({ ...t, amount: true }));
                      }}
                      editable={!busy}
                      layout={{ flex: 1 }}
                    />
                  </View>
                  {attempted || touched.amount ? (
                    errors.amount ? (
                      <AppText {...errorText()}>{errors.amount}</AppText>
                    ) : null
                  ) : null}
                </View>
              </View>

              <View layout={{ marginTop: 16 }}>
                <DateField
                  label="Payment date"
                  value={dateText}
                  onChange={(iso) => {
                    setDateText(iso);
                    setTouched((t) => ({ ...t, date: true }));
                  }}
                  placeholder={today()}
                  disabled={busy}
                />
                {attempted || touched.date ? (
                  errors.date ? (
                    <AppText {...errorText()}>{errors.date}</AppText>
                  ) : null
                ) : null}
              </View>
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  );
}
