import { calendarDateToIso, DateField, isoToCalendarDate, today } from "@/components/date-field";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { ReceiptsSection } from "@/components/transactions/receipts-section";
import { TaxReliefPicker } from "@/components/transactions/tax-relief-picker";
import { TaxReliefCategoryKey } from "@/interface/tax-relief";
import { balanceDelta, TransactionCategory, TransactionInterface, TransactionType } from "@/interface/transaction";
import { useCreateTransaction, useDeleteTransaction, useUpdateTransaction } from "@/services/transaction";
import { paymentLine } from "@/local/capture-account-service";
import { useLinkableAccounts } from "@/services/transaction-capture";
import { AmountField } from "@/components/silver/amount-field";
import { Dropdown, DropdownOption } from "@/components/silver/dropdown";
import { SwitchRow } from "@/components/silver/switch-row";
import { useCanUnlinkLiability, useGetLiabilities, useLiabilityMatch } from "@/services/liability";
import { useRepeats, useRepeatTransaction } from "@/services/recurring";
import { Frequency, FREQUENCIES, FREQUENCY_WORDS, formatDue, nextDue, today as ymdToday } from "@/local/recurring-service";
import { useFormatRM } from "@/hooks/use-format-rm";
import { chipClass, chipTextClass, fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useEffect, useRef, useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { CategoryIconPicker, IconOption } from "./category-icon-picker";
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
} from "./category";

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

type Props = {
  visible: boolean;
  onClose: () => void;
  transaction?: TransactionInterface | null;
  /** Rendered under the sheet title (the quick-add mode switcher). */
  switcher?: ReactNode;
  /** Rendered inside the quick-add popup's own Modal. */
  embedded?: boolean;
  /** A new transaction starts as this type (e.g. a transfer from an account's screen). */
  initialType?: TransactionType;
  /** A new transaction starts linked to this account line (allocation id). */
  initialAllocationId?: number | null;
  /** When editing, offers Delete in the footer (the caller confirms and removes it). */
  onDelete?: () => void;
};

/** Dropdown value for "not linked to an account". */
const NO_ACCOUNT = "none";

export function AddTransactionModal({
  visible,
  onClose,
  transaction,
  switcher,
  embedded,
  initialType,
  initialAllocationId,
  onDelete,
}: Props) {
  const isEditing = !!transaction;
  const { formatRM } = useFormatRM();
  const { data: accounts = [] } = useLinkableAccounts();

  const [type, setType] = useState<TransactionType>("expense");
  const [category, setCategory] = useState<TransactionCategory | null>(null);
  const [amount, setAmount] = useState("");
  const [occurredDate, setOccurredDate] = useState<Date | null>(null);
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  // Also repeat it from its date: every day, week or month. Not for one that already repeats.
  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<Frequency>("MONTHLY");
  /** An expense can count toward a commitment or debt: "none" or its id. */
  const [payingId, setPayingId] = useState("none");
  const { data: liabilities = [] } = useGetLiabilities();
  const { pick: linkLiability, undo: unlinkLiability } = useLiabilityMatch();
  const { data: canUnlink = false } = useCanUnlinkLiability(transaction?.liability_id != null ? transaction.id : null);
  const [taxReliefCategory, setTaxReliefCategory] = useState<TaxReliefCategoryKey | null>(null);
  const [assessmentYear, setAssessmentYear] = useState("");
  // The linked line; for a transfer, its From line.
  const [accountId, setAccountId] = useState<string>(NO_ACCOUNT);
  const [toAccountId, setToAccountId] = useState<string>(NO_ACCOUNT);
  // Set only in the "Add" flow, the moment a receipt is attached before the
  // transaction has otherwise been saved — see ensureDraftTransaction below.
  const [draftTransactionId, setDraftTransactionId] = useState<number | null>(null);
  // The same draft, until it is saved. Whichever way the sheet goes away
  // without saving (close, drag down, switching quick-add form), it is deleted.
  const unsavedDraft = useRef<number | null>(null);

  const { mutateAsync: createTransaction, isPending: isCreating } = useCreateTransaction();
  const { mutateAsync: updateTransaction, isPending: isUpdating } = useUpdateTransaction();
  const { mutateAsync: repeatTransaction } = useRepeatTransaction();
  const { data: repeats = [] } = useRepeats();
  const { mutateAsync: deleteTransaction } = useDeleteTransaction();
  const { error, isVisible, hideError, showError } = useErrorModal();

  useEffect(() => {
    if (!visible) {
      const orphan = unsavedDraft.current;
      unsavedDraft.current = null;
      // deleteTransaction also cleans up the draft's receipts.
      if (orphan != null) deleteTransaction(orphan).catch(() => {});
      return;
    }

    setOccurredDate(transaction ? isoToCalendarDate(transaction.occurred_at) : today());

    setType(transaction?.type ?? initialType ?? "expense");
    setCategory(transaction?.category ?? null);
    setAmount(transaction ? String(transaction.amount) : "");
    setDescription(transaction?.description ?? "");
    setAccountId(
      transaction?.allocation_id != null
        ? String(transaction.allocation_id)
        : !transaction && initialAllocationId != null
          ? String(initialAllocationId)
          : NO_ACCOUNT,
    );
    setToAccountId(transaction?.to_allocation_id != null ? String(transaction.to_allocation_id) : NO_ACCOUNT);
    setNote(transaction?.note ?? "");
    setNoteOpen(!!transaction?.note);
    setRepeat(false);
    setFrequency("MONTHLY");
    setPayingId("none");
    setTaxReliefCategory((transaction?.tax_relief_category as TaxReliefCategoryKey | null) ?? null);
    setAssessmentYear(transaction?.assessment_year ? String(transaction.assessment_year) : "");
    setDraftTransactionId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, transaction]);

  const buildData = () => {
    const isoDate = occurredDate ? calendarDateToIso(occurredDate) : null;
    const numericAmount = Number(amount);
    const isExpense = type === "expense";
    const isTransfer = type === "transfer";
    const parsedAssessmentYear = Number(assessmentYear);
    const line = (id: string) => (id === NO_ACCOUNT ? null : Number(id));

    return {
      isoDate,
      numericAmount,
      data: {
        type,
        amount: numericAmount,
        occurred_at: isoDate ?? undefined,
        description: description.trim() || null,
        note: note.trim() || null,
        category: isTransfer ? null : category,
        tax_relief_category: isExpense ? taxReliefCategory : null,
        assessment_year:
          isExpense && taxReliefCategory && parsedAssessmentYear > 0 ? parsedAssessmentYear : null,
        allocation_id: line(accountId),
        to_allocation_id: isTransfer ? line(toAccountId) : null,
      },
    };
  };

  // Lazily creates the transaction the first time a receipt is attached
  // during the "Add" flow, so Receipts has a real transaction_id to attach
  // to before the user taps "Add transaction". Subsequent attaches reuse
  // the same draft id; the final save updates it instead of re-creating it.
  const ensureDraftTransaction = async (): Promise<number> => {
    if (draftTransactionId != null) return draftTransactionId;

    const { isoDate, numericAmount, data } = buildData();
    if (!isoDate || !numericAmount || numericAmount <= 0) {
      throw new Error("Enter an amount and date first, then attach a receipt.");
    }

    const created = await createTransaction(data);
    setDraftTransactionId(created.id);
    unsavedDraft.current = created.id;
    return created.id;
  };

  const handleSave = async () => {
    const { isoDate, numericAmount, data } = buildData();
    if (!isoDate || !numericAmount || numericAmount <= 0) return;

    try {
      if (isEditing) {
        const updated = await updateTransaction({ id: transaction.id, data });
        if (canRepeat && repeat && updated) await repeatTransaction({ txn: updated, frequency });
        if (canLink && payingId !== "none") {
          await linkLiability.mutateAsync({ transactionId: transaction.id, liabilityId: Number(payingId) });
        }
      } else {
        // A receipt already attached created the row: finalize it.
        const saved =
          draftTransactionId != null
            ? await updateTransaction({ id: draftTransactionId, data })
            : await createTransaction(data);
        // Saved now: if counting it toward a commitment fails, a retry updates this one instead of adding another.
        if (saved && draftTransactionId == null) {
          setDraftTransactionId(saved.id);
          unsavedDraft.current = null;
        }
        if (canLink && payingId !== "none" && saved) {
          await linkLiability.mutateAsync({ transactionId: saved.id, liabilityId: Number(payingId) });
        }
        if (repeat && saved) await repeatTransaction({ txn: saved, frequency });
      }
      unsavedDraft.current = null;
      haptic.success();
      onClose();
    } catch (err: any) {
      haptic.error();
      showError(err?.response?.data ?? { message: err?.message ?? "Unknown error" });
    }
  };

  // An expense can be counted toward a commitment or debt: that pays it down. Added or edited, until it is.
  const canRepeat = !isEditing || transaction.recurring_id == null;
  const ownRepeat = isEditing && transaction.recurring_id != null ? repeats.find((r) => r.id === transaction.recurring_id) : undefined;
  const nextRepeatText = occurredDate ? formatDue(nextDue(ymdToday(occurredDate), frequency, occurredDate.getDate())) : "";
  const isLinkedPayment = isEditing && type === "expense" && transaction.liability_id != null;
  const canLink = type === "expense" && !isLinkedPayment;
  const payingOptions: DropdownOption<string>[] = [
    { value: "none", label: "None" },
    ...liabilities
      .filter((l) => l.status !== "INACTIVE")
      .map((l) => ({ value: String(l.id), label: l.name || "Commitment" })),
  ];

  const lineOf = (id: string) => accounts.find((a) => String(a.allocation_id) === id);
  const linked = lineOf(accountId);
  const linkedTo = lineOf(toAccountId);
  /**
   * One choice per account, by its name: choosing it uses its default
   * (payment) line. A transaction already on another line of an account
   * keeps that line while the account stays chosen.
   */
  const accountChoices = (current: string, exceptAsset?: number): DropdownOption<string>[] => {
    const held = lineOf(current);
    const assets = [...new Set(accounts.map((a) => a.asset_id))].filter((id) => id !== exceptAsset);
    return assets.flatMap((assetId) => {
      const line = held?.asset_id === assetId ? held : paymentLine(accounts, assetId);
      return line ? [{ value: String(line.allocation_id), label: line.account_name }] : [];
    });
  };
  const accountOptions: DropdownOption<string>[] = [
    { value: NO_ACCOUNT, label: "Not linked" },
    ...accountChoices(accountId),
  ];
  const isTransfer = type === "transfer";
  // A transfer's two sides: pick each account; the To list leaves out the From account.
  const pickAccount: DropdownOption<string> = { value: NO_ACCOUNT, label: "Choose an account" };
  const fromOptions = [pickAccount, ...accountChoices(accountId)];
  const toOptions = [pickAccount, ...accountChoices(toAccountId, linked?.asset_id)];

  // Spell out what saving does to the balance, so linking is never a surprise.
  const numeric = Number(amount);
  const money = formatRM(numeric, { decimals: true });
  const accountEffect =
    numeric > 0
      ? [
          linked && `${linked.account_name} goes ${balanceDelta(type, numeric) > 0 ? "up" : "down"} by ${money}`,
          isTransfer && linkedTo && `${linkedTo.account_name} goes up by ${money}`,
        ]
          .filter(Boolean)
          .join("\n") || null
      : null;

  const changeType = (t: TransactionType) => {
    if (t === type) return;
    setType(t);
    // Expense and income categories mean different things; a transfer has none.
    setCategory(null);
    if (t !== "transfer") setToAccountId(NO_ACCOUNT);
  };

  const categoryOptions = type === "income" ? INCOME_OPTIONS : EXPENSE_OPTIONS;

  const isSaving = isCreating || isUpdating;
  const isoPreview = occurredDate ? calendarDateToIso(occurredDate) : null;
  const transferReady = !isTransfer || (!!linked && !!linkedTo && linked.asset_id !== linkedTo.asset_id);
  const isComplete = !!amount && Number(amount) > 0 && !!isoPreview && transferReady;

  return (
    <SheetHost visible={visible} onClose={onClose} embedded={embedded}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        fill
        title={isEditing ? "Edit transaction" : "Add transaction"}
        onClose={onClose}
        header={isEditing ? undefined : switcher}
        footer={
          <View className="gap-2">
            <SilverButton
              label={isSaving ? "Saving..." : isEditing ? "Save changes" : "Add transaction"}
              variant="primary"
              full
              disabled={!isComplete || isSaving}
              onPress={handleSave}
            />
            {isEditing && onDelete ? (
              <SilverButton label="Delete transaction" variant="danger" full onPress={onDelete} />
            ) : null}
          </View>
        }
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 8 }}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        >
          <Text className={labelClass}>Type</Text>
          <TypeSwitch value={type} onChange={changeType} />
          {isTransfer && (
            // Money sent to someone else leaves the user's money, so it's spending, not a transfer.
            <Text className="mt-2 font-sans text-[13px] leading-5 text-ink-soft">
              Between your own accounts.{" "}
              <Text
                className="font-sans-semibold text-verdigris-lt"
                onPress={() => changeType("expense")}
                accessibilityRole="button"
              >
                Sending to someone else? Add it as an expense.
              </Text>
            </Text>
          )}

          {!isTransfer && (
            <View className="mt-4">
              <Text className={labelClass}>
                Category
                <Text className="font-sans text-ink-soft">
                  {category ? ` · ${categoryLabel(type, category)}` : " · hold an icon to see its name"}
                </Text>
              </Text>
              <CategoryIconPicker
                options={categoryOptions}
                value={category}
                // Tapping the selected category again clears it ("Others" in Reports).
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
              <Text className={labelClass}>Date</Text>
              <DateField value={occurredDate} onChange={setOccurredDate} accentColor={palette.verdigrisLt} />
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
                  // Both sides can't be the same account.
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
          {accountEffect && (
            <Text className="-mt-2 mb-4 font-sans text-[13px] leading-5 text-ink-soft">{accountEffect}</Text>
          )}
          {isLinkedPayment && (
            <View className="mb-4 flex-row items-center justify-between">
              <Text className="flex-1 font-sans text-[14px] leading-5 text-ink-soft">
                Counts toward {liabilities.find((l) => l.id === transaction.liability_id)?.name || "a commitment"}
              </Text>
              {canUnlink && (
              <TouchableOpacity
                activeOpacity={PRESSED_OPACITY}
                accessibilityRole="button"
                accessibilityLabel="Stop counting this toward the commitment"
                className="min-h-11 justify-center pl-4"
                onPress={async () => {
                  try {
                    await unlinkLiability.mutateAsync(transaction.id);
                    haptic.success();
                    onClose();
                  } catch (err: any) {
                    haptic.error();
                    showError({ message: err?.message ?? "Could not unlink" });
                  }
                }}
              >
                <Text className="font-sans-semibold text-[14px] leading-5 underline" style={{ color: palette.verdigrisLt }}>
                  Unlink
                </Text>
              </TouchableOpacity>
              )}
            </View>
          )}
          {canLink && payingOptions.length > 1 && (
            <>
              <Dropdown
                label="Counts toward (optional)"
                value={payingId}
                options={payingOptions}
                onChange={setPayingId}
                resetKey={visible}
              />
              {payingId !== "none" && (
                <Text className="-mt-2 mb-4 font-sans text-[13px] leading-5 text-ink-soft">
                  Saving counts {money} toward it, and pays down its balance if it has one.
                </Text>
              )}
            </>
          )}

          {canRepeat && (
            <View className="mb-4">
              <SwitchRow
                title="Repeat"
                description={
                  repeat
                    ? "Choose how often. You confirm each one before it's recorded."
                    : "For salary, a transfer, a subscription or a daily habit."
                }
                value={repeat}
                onValueChange={setRepeat}
              />
              {repeat && (
                <>
                  <View accessibilityRole="radiogroup" className="mt-2 flex-row gap-2">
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
                  {nextRepeatText !== "" && (
                    <Text className="mt-2 font-sans text-[13px] leading-5 text-ink-soft">
                      Next one is due {nextRepeatText}.
                    </Text>
                  )}
                </>
              )}
            </View>
          )}
          {ownRepeat && (
            <Text className="mb-4 font-sans text-[14px] leading-5 text-ink-soft">
              Part of a {FREQUENCY_WORDS[ownRepeat.frequency].label.toLowerCase()} repeat. Stop it from Repeating on the Activity screen.
            </Text>
          )}

          <View className="mb-4">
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

          {type === "expense" && (
            <TaxReliefPicker
              resetKey={visible}
              categoryKey={taxReliefCategory}
              assessmentYear={assessmentYear}
              onChangeCategory={(key) => {
                setTaxReliefCategory(key);
                if (key && !assessmentYear) setAssessmentYear(String(new Date().getFullYear()));
              }}
              onChangeAssessmentYear={setAssessmentYear}
            />
          )}

          {isEditing ? (
            <ReceiptsSection transactionId={transaction.id} />
          ) : (
            <ReceiptsSection transactionId={draftTransactionId} onRequireTransactionId={ensureDraftTransaction} />
          )}

          {/* Note, tucked away until wanted */}
          {noteOpen ? (
            <View className="mt-4">
              <Text className={labelClass}>Note</Text>
              <TextInput
                placeholder="Any extra detail"
                value={note}
                onChangeText={setNote}
                multiline
                autoFocus={!note}
                placeholderTextColor={palette.inkFaint}
                selectionColor={palette.verdigrisLt}
                className={fieldClass + " py-3"}
              />
            </View>
          ) : (
            <TouchableOpacity
              onPress={() => setNoteOpen(true)}
              activeOpacity={PRESSED_OPACITY}
              accessibilityRole="button"
              className="mt-2 min-h-11 flex-row items-center gap-2 self-start"
            >
              <Ionicons name="create-outline" size={18} color={palette.inkSoft} />
              <Text className="font-sans text-[14px] leading-5 text-ink-soft">Add a note</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}

const TYPE_ICONS: Record<TransactionType, keyof typeof Ionicons.glyphMap> = {
  income: "arrow-down",
  expense: "arrow-up",
  transfer: "swap-horizontal",
};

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
