import { useMemo } from "react";
import { useLinkableAccounts } from "../../services/transaction-capture";
import { Dropdown, type DropdownOption } from "../silver/dropdown";

const NONE = "none";

/**
 * Which account a liability payment is paid from: one choice per account
 * (its default line takes the payment), or none, which records the payment
 * without moving any balance.
 *
 * Port of mobile/components/liability/pay-from.tsx, verbatim logic: choices
 * come from useLinkableAccounts() (cash lines of active accounts, default
 * line first per account), deduped by asset_id in returned order. The
 * compact Dropdown renders the "Pay from" label inside the field.
 */
export function PayFromDropdown({
  value,
  onChange,
  resetKey,
}: {
  /** undefined = nothing chosen yet; null = deliberately no account. */
  value: number | null | undefined;
  onChange: (assetId: number | null) => void;
  resetKey?: unknown;
}) {
  const { data: lines = [] } = useLinkableAccounts();
  const options = useMemo<DropdownOption<string>[]>(() => {
    const seen = new Set<number>();
    const accounts: DropdownOption<string>[] = [];
    for (const l of lines) {
      if (seen.has(l.asset_id)) continue;
      seen.add(l.asset_id);
      accounts.push({ value: String(l.asset_id), label: l.account_name });
    }
    return [{ value: NONE, label: "No account (balance unchanged)" }, ...accounts];
  }, [lines]);

  // Nothing chosen (or the chosen account was deleted) shows the placeholder.
  const current =
    value === null
      ? NONE
      : value !== undefined && options.some((o) => o.value === String(value))
        ? String(value)
        : "";

  return (
    <Dropdown
      label="Pay from"
      value={current}
      placeholder="Select account"
      compact
      options={options}
      onChange={(v) => onChange(v === NONE ? null : Number(v))}
      resetKey={resetKey}
    />
  );
}
