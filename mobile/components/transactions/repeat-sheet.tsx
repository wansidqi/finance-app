import { DateField, isoToCalendarDate } from "@/components/date-field";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { CategoryIconPicker, IconOption } from "@/components/transactions/category-icon-picker";
import {
  categoryLabel,
  INCOME_CATEGORIES,
  INCOME_CATEGORY_ICONS,
  INCOME_CATEGORY_LABELS,
  SPENDING_CATEGORIES,
  SPENDING_CATEGORY_ICONS,
  SPENDING_CATEGORY_LABELS,
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_TYPES,
} from "@/components/transactions/category";
import { AmountField } from "@/components/silver/amount-field";
import { Dropdown, DropdownOption } from "@/components/silver/dropdown";
import { chipClass, chipTextClass, fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { TransactionCategory, TransactionType } from "@/interface/transaction";
import { paymentLine } from "@/local/capture-account-service";
import { FREQUENCIES, FREQUENCY_WORDS, type Frequency, type Repeat } from "@/local/recurring-service";
import { useUpdateRepeat } from "@/services/recurring";
import { useLinkableAccounts } from "@/services/transaction-capture";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";

const EXPENSE_OPTIONS: IconOption<TransactionCategory>[] = SPENDING_CATEGORIES.map((c) => ({
  value: c,
  icon: SPENDING_CATEGORY_ICONS[c],
  label: SPENDING_CATEGORY_LABELS[c],
}));
const INCOME_OPTIONS: IconOption<TransactionCategory>[] = INCOME_CATEGORIES.map((c) => ({
  value: c,
  icon: INCOME_CATEGORY_ICONS[c],
  label: INCOME_CATEGORY_LABELS[c],
}));

/** Dropdown value for "not linked to an account". */
const NO_ACCOUNT = "none";

const TYPE_ICONS: Record<TransactionType, keyof typeof Ionicons.glyphMap> = {
  income: "arrow-down",
  expense: "arrow-up",
  transfer: "swap-horizontal",
};

/** A picked calendar day as the date-only string a repeat stores (YYYY-MM-DD). */
function calendarDateToYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

type Props = {
  visible: boolean;
  onClose: () => void;
  /** The repeat being edited. */
  repeat: Repeat | null;
};

/**
 * Edits a running repeat: its type, category, amount, accounts, frequency,
 * description and the date it is next due. Only the fields are changed; the
 * transactions already recorded from it stay as they are.
 */
export function RepeatSheet({ visible, onClose, repeat }: Props) {
  const { data: accounts = [] } = useLinkableAccounts();
  const { mutateAsync: updateRepeat, isPending } = useUpdateRepeat();
  const { error, isVisible, hideError, showError } = useErrorModal();

  const [type, setType] = useState<TransactionType>("expense");
  const [category, setCategory] = useState<TransactionCategory | null>(null);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [frequency, setFrequency] = useState<Frequency>("MONTHLY");
  const [nextDate, setNextDate] = useState<Date | null>(null);
  const [accountId, setAccountId] = useState<string>(NO_ACCOUNT);
  const [toAccountId, setToAccountId] = useState<string>(NO_ACCOUNT);

  useEffect(() => {
    if (!visible || !repeat) return;
    setType(repeat.type);
    setCategory(repeat.category);
    setAmount(String(repeat.amount));
    setDescription(repeat.description ?? "");
    setFrequency(repeat.frequency);
    setNextDate(isoToCalendarDate(repeat.next_due));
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
  const accountOptions: DropdownOption<string>[] = [{ value: NO_ACCOUNT, label: "Not linked" }, ...accountChoices(accountId)];
  const categoryOptions = type === "income" ? INCOME_OPTIONS : EXPENSE_OPTIONS;

  const changeType = (t: TransactionType) => {
    if (t === type) return;
    setType(t);
    setCategory(null);
    if (t !== "transfer") setToAccountId(NO_ACCOUNT);
  };

  const numeric = Number(amount);
  const isoDate = nextDate ? calendarDateToYmd(nextDate) : null;
  const transferReady = !isTransfer || (!!linked && !!linkedTo && linked.asset_id !== linkedTo.asset_id);
  const isComplete = numeric > 0 && !!isoDate && transferReady;

  const handleSave = async () => {
    if (!repeat || !isoDate) return;
    const line = (id: string) => (id === NO_ACCOUNT ? null : Number(id));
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
      onClose();
    } catch (e: any) {
      haptic.error();
      showError({ message: e?.message ?? "Could not save the repeat" });
    }
  };

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        fill
        title="Edit repeat"
        subtitle="Changes apply to the next one recorded"
        onClose={onClose}
        footer={
          <SilverButton
            label={isPending ? "Saving..." : "Save changes"}
            full
            disabled={!isComplete || isPending}
            onPress={handleSave}
          />
        }
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 8 }}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <Text className={labelClass}>Type</Text>
          <TypeSwitch value={type} onChange={changeType} />

          {!isTransfer && (
            <View className="mt-4">
              <Text className={labelClass}>
                Category
                <Text className="font-sans text-ink-soft">
                  {category ? ` · ${categoryLabel(type, category)}` : " · optional"}
                </Text>
              </Text>
              <CategoryIconPicker
                options={categoryOptions}
                value={category}
                onChange={(c) => setCategory((prev) => (prev === c ? null : c))}
                allowDeselect
                accessibilityLabel={type === "income" ? "Income category" : "Spending category"}
              />
            </View>
          )}

          <View className="mb-4 mt-4 flex-row gap-3">
            <View className="flex-1">
              <AmountField label="Amount" value={amount} onChangeText={setAmount} />
            </View>
            <View className="flex-1">
              <Text className={labelClass}>Next due</Text>
              <DateField value={nextDate} onChange={setNextDate} accentColor={palette.verdigrisLt} />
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
                  if (lineOf(id) && lineOf(id)?.asset_id === lineOf(toAccountId)?.asset_id) setToAccountId(NO_ACCOUNT);
                }}
                resetKey={visible}
              />
              <Dropdown label="To" value={toAccountId} options={toOptions} onChange={setToAccountId} resetKey={visible} />
            </>
          ) : (
            <Dropdown
              label="Account (optional)"
              value={accountId}
              options={accountOptions}
              onChange={setAccountId}
              resetKey={visible}
            />
          )}

          <Text className={labelClass + " mt-2"}>Repeats</Text>
          <View accessibilityRole="radiogroup" className="flex-row gap-2">
            {FREQUENCIES.map((f) => (
              <TouchableOpacity
                key={f}
                activeOpacity={PRESSED_OPACITY}
                accessibilityRole="radio"
                accessibilityLabel={`Repeat ${FREQUENCY_WORDS[f].label.toLowerCase()}`}
                accessibilityState={{ selected: frequency === f }}
                onPress={() => {
                  if (f !== frequency) haptic.select();
                  setFrequency(f);
                }}
                className={chipClass(frequency === f)}
              >
                <Text maxFontSizeMultiplier={1.3} className={chipTextClass(frequency === f)}>
                  {FREQUENCY_WORDS[f].label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <View className="mb-4 mt-4">
            <Text className={labelClass}>Description (optional)</Text>
            <TextInput
              placeholder={isTransfer ? "e.g., Top up, Monthly savings" : "e.g., Salary, Groceries"}
              value={description}
              onChangeText={setDescription}
              placeholderTextColor={palette.inkFaint}
              selectionColor={palette.verdigrisLt}
              className={fieldClass}
            />
          </View>
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}

/** Income / Expense / Transfer: three equal segments, every option one tap. */
function TypeSwitch({ value, onChange }: { value: TransactionType; onChange: (t: TransactionType) => void }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="Type" className="flex-row gap-2">
      {TRANSACTION_TYPES.map((t) => {
        const selected = t === value;
        return (
          <TouchableOpacity
            key={t}
            activeOpacity={PRESSED_OPACITY}
            onPress={() => {
              if (selected) return;
              haptic.select();
              onChange(t);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={TRANSACTION_TYPE_LABELS[t]}
            className={`min-h-[44px] flex-1 flex-row items-center justify-center gap-1.5 rounded-full border px-2 ${
              selected ? "border-verdigris-lt bg-verdigris-deep" : "border-verdigris-deep"
            }`}
          >
            <Ionicons name={TYPE_ICONS[t]} size={15} color={selected ? palette.inkBright : palette.inkSoft} />
            <Text
              maxFontSizeMultiplier={1.3}
              numberOfLines={1}
              className={`text-[14px] leading-5 ${selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink"}`}
            >
              {TRANSACTION_TYPE_LABELS[t]}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}
