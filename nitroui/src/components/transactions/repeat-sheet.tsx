import { useEffect, useState } from "react";
import {
  TextInput,
  ScrollView,
  ScrollViewContent,
  View,
} from "nitro-ui-renderer";
import { palette } from "../../constants/palette";
import { haptic } from "../../constants/motion";
import type { TransactionCategory, TransactionType } from "../../interface/transaction";
import { paymentLine } from "../../local/capture-account-service";
import {
  FREQUENCIES,
  FREQUENCY_WORDS,
  today as ymdToday,
  type Frequency,
  type Repeat,
} from "../../local/recurring-service";
import { useUpdateRepeat } from "../../services/recurring";
import { useLinkableAccounts } from "../../services/transaction-capture";
import { AmountField } from "../silver/amount-field";
import { AppText } from "../silver/app-text";
import { DateField } from "../silver/date-field";
import { Dropdown, type DropdownOption } from "../silver/dropdown";
import {
  errorText,
  fieldBoxLayout,
  fieldBoxStyle,
  fieldLabelText,
} from "../silver/field-styles";
import { Sheet } from "../silver/sheet";
import { SheetHost } from "../silver/sheet-host";
import { SilverButton } from "../silver/silver-button";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";
import {
  INCOME_CATEGORIES,
  INCOME_CATEGORY_ICONS,
  INCOME_CATEGORY_LABELS,
  SPENDING_CATEGORIES,
  SPENDING_CATEGORY_ICONS,
  SPENDING_CATEGORY_LABELS,
  categoryLabel,
} from "./category";
import {
  CategoryIconPicker,
  FrequencyChip,
  TypeSwitch,
  type IconOption,
} from "./transaction-sheet";

/** Dropdown value for "not linked to an account". */
const NO_ACCOUNT = "none";

const EXPENSE_OPTIONS: IconOption[] = SPENDING_CATEGORIES.map((c) => ({
  value: c,
  icon: SPENDING_CATEGORY_ICONS[c],
  label: SPENDING_CATEGORY_LABELS[c],
}));
const INCOME_OPTIONS: IconOption[] = INCOME_CATEGORIES.map((c) => ({
  value: c,
  icon: INCOME_CATEGORY_ICONS[c],
  label: INCOME_CATEGORY_LABELS[c],
}));

function isRealYmd(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return false;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return (
    date.getUTCFullYear() === Number(m[1]) &&
    date.getUTCMonth() === Number(m[2]) - 1 &&
    date.getUTCDate() === Number(m[3])
  );
}

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The repeat being edited. */
  repeat: Repeat | null;
};

/**
 * Edits a running repeat: its type, category, amount, accounts, frequency,
 * description and the date it is next due. Ported from mobile's RepeatSheet;
 * only the fields are changed — transactions already recorded from it stay
 * as they are.
 */
export function RepeatSheet({ visible, onClose, repeat }: Props) {
  const { data: accounts = [] } = useLinkableAccounts();
  const { mutateAsync: updateRepeat } = useUpdateRepeat();
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [session, setSession] = useState(0);
  const [saving, setSaving] = useState(false);
  const [type, setType] = useState<TransactionType>("expense");
  const [category, setCategory] = useState<TransactionCategory | null>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("MONTHLY");
  const [nextDue, setNextDue] = useState(ymdToday());
  const [accountId, setAccountId] = useState<string>(NO_ACCOUNT);
  const [toAccountId, setToAccountId] = useState<string>(NO_ACCOUNT);

  useEffect(() => {
    if (!visible || !repeat) return;
    setSession((s) => s + 1);
    setSaving(false);
    setType(repeat.type);
    setCategory(repeat.category);
    setAmount(String(repeat.amount));
    setDescription(repeat.description ?? "");
    setFrequency(repeat.frequency);
    setNextDue(repeat.next_due || ymdToday());
    setAccountId(repeat.allocation_id != null ? String(repeat.allocation_id) : NO_ACCOUNT);
    setToAccountId(repeat.to_allocation_id != null ? String(repeat.to_allocation_id) : NO_ACCOUNT);
  }, [visible, repeat]);

  const lineOf = (id: string) => accounts.find((a) => String(a.allocation_id) === id);
  const linked = lineOf(accountId);
  const linkedTo = lineOf(toAccountId);

  /** One choice per account, by its name: choosing it uses its default (payment) line. */
  const accountChoices = (current: string, exceptAsset?: number): DropdownOption<string>[] => {
    const held = lineOf(current);
    const assets = [...new Set(accounts.map((a) => a.asset_id))].filter((id) => id !== exceptAsset);
    return assets.flatMap((assetId) => {
      const line = held?.asset_id === assetId ? held : paymentLine(accounts, assetId);
      return line ? [{ value: String(line.allocation_id), label: line.account_name }] : [];
    });
  };

  const isTransfer = type === "transfer";
  const pickAccount: DropdownOption<string> = { value: NO_ACCOUNT, label: "Choose an account" };
  const fromOptions = [pickAccount, ...accountChoices(accountId)];
  const toOptions = [pickAccount, ...accountChoices(toAccountId, linked?.asset_id)];
  const accountOptions: DropdownOption<string>[] = [
    { value: NO_ACCOUNT, label: "Not linked" },
    ...accountChoices(accountId),
  ];
  const categoryOptions = type === "income" ? INCOME_OPTIONS : EXPENSE_OPTIONS;

  const changeType = (t: TransactionType) => {
    if (t === type) return;
    setType(t);
    setCategory(null);
    if (t !== "transfer") setToAccountId(NO_ACCOUNT);
  };

  const numeric = Number(amount);
  const validDate = isRealYmd(nextDue);
  const isoDate = validDate ? nextDue.trim() : null;
  const transferReady = !isTransfer || (!!linked && !!linkedTo && linked.asset_id !== linkedTo.asset_id);
  const isComplete = numeric > 0 && !!isoDate && transferReady;

  const errorPayload = (err: unknown) => {
    const anyErr = err as { response?: { data?: unknown }; message?: unknown } | null;
    if (anyErr?.response?.data != null) return anyErr.response.data;
    return { message: err instanceof Error ? err.message : String(err) };
  };

  const handleSave = () => {
    if (!repeat || !isoDate || !isComplete || saving) return;
    setSaving(true);
    const line = (id: string) => (id === NO_ACCOUNT ? null : Number(id));
    (async () => {
      try {
        await updateRepeat({
          id: repeat.id,
          patch: {
            type,
            amount: numeric,
            description: description.trim() || null,
            category: isTransfer ? null : category,
            allocation_id: line(accountId),
            to_allocation_id: isTransfer ? line(toAccountId) : null,
            frequency,
            next_due: isoDate,
          },
        });
        haptic.success();
        setSaving(false);
        onClose();
      } catch (err) {
        haptic.error();
        setSaving(false);
        showError(errorPayload(err));
      }
    })();
  };

  const dateHint = nextDue.trim() && !validDate ? "Enter a real date like 2026-12-20." : undefined;

  return (
    <>
      <SheetHost visible={visible} onClose={onClose}>
        <Sheet
          fill
          title="Edit repeat"
          subtitle="Changes apply to the next one recorded"
          onClose={onClose}
          footer={
            <SilverButton
              label={saving ? "Saving" : "Save changes"}
              variant="primary"
              full
              disabled={!isComplete || saving}
              loading={saving}
              onPress={handleSave}
            />
          }
        >
          <ScrollView layout={{ flex: 1 }} showsVerticalScrollIndicator={false}>
            <ScrollViewContent layout={{ paddingBottom: 8 }}>
              <AppText {...fieldLabelText()}>Type</AppText>
              <TypeSwitch value={type} onChange={changeType} />

              {!isTransfer ? (
                <View layout={{ marginTop: 16 }}>
                  <View layout={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
                    <AppText fontWeight="semibold" fontSize={13} lineHeight={16} color={palette.inkSoft}>
                      Category
                    </AppText>
                    <AppText fontSize={13} lineHeight={16} color={palette.inkSoft}>
                      {category ? ` · ${categoryLabel(type, category)}` : " · optional"}
                    </AppText>
                  </View>
                  <CategoryIconPicker
                    options={categoryOptions}
                    value={category}
                    onChange={(c) => setCategory((prev) => (prev === c ? null : c))}
                  />
                </View>
              ) : null}

              <View layout={{ marginTop: 16, marginBottom: 16, flexDirection: "row", gap: 12 }}>
                <View layout={{ flex: 1 }}>
                  <AmountField
                    label="Amount"
                    value={amount}
                    onChangeText={setAmount}
                    hint={amount.trim() !== "" && !(numeric > 0) ? "Enter an amount greater than zero" : undefined}
                  />
                </View>
                <View layout={{ flex: 1 }}>
                  <DateField label="Next due" value={nextDue} onChange={setNextDue} placeholder={ymdToday()} />
                  {dateHint ? <AppText {...errorText()}>{dateHint}</AppText> : null}
                </View>
              </View>

              {isTransfer ? (
                <>
                  <Dropdown
                    label="From"
                    value={accountId}
                    options={fromOptions}
                    onChange={(id) => {
                      setAccountId(id);
                      if (lineOf(id) && lineOf(id)?.asset_id === lineOf(toAccountId)?.asset_id) {
                        setToAccountId(NO_ACCOUNT);
                      }
                    }}
                    resetKey={session}
                  />
                  <Dropdown
                    label="To"
                    value={toAccountId}
                    options={toOptions}
                    onChange={setToAccountId}
                    resetKey={session}
                  />
                </>
              ) : (
                <Dropdown
                  label="Account (optional)"
                  value={accountId}
                  options={accountOptions}
                  onChange={setAccountId}
                  resetKey={session}
                />
              )}

              <AppText {...fieldLabelText()}>Repeats</AppText>
              <View layout={{ flexDirection: "row", gap: 8 }}>
                {FREQUENCIES.map((f) => (
                  <FrequencyChip
                    key={f}
                    label={FREQUENCY_WORDS[f].label}
                    selected={frequency === f}
                    onPress={() => setFrequency(f)}
                  />
                ))}
              </View>

              <View layout={{ marginTop: 16, marginBottom: 8 }}>
                <AppText {...fieldLabelText()}>Description (optional)</AppText>
                <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
                  <TextInput
                    key={`desc-${session}`}
                    defaultValue={description}
                    placeholder={isTransfer ? "e.g., Top up, Monthly savings" : "e.g., Salary, Groceries"}
                    layout={{ flex: 1 }}
                    onTextChanged={(change) => setDescription(change.text)}
                  />
                </View>
              </View>
            </ScrollViewContent>
          </ScrollView>
        </Sheet>
      </SheetHost>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
    </>
  );
}
