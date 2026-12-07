import { calendarDateToIso, DateField, isoToCalendarDate, today } from "@/components/date-field";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { ReceiptsSection } from "@/components/transactions/receipts-section";
import { TaxReliefPicker } from "@/components/transactions/tax-relief-picker";
import { TaxReliefCategoryKey } from "@/interface/tax-relief";
import { SpendingCategory, TransactionInterface, TransactionType } from "@/interface/transaction";
import { useCreateTransaction, useDeleteTransaction, useUpdateTransaction } from "@/services/transaction";
import { AmountField } from "@/components/silver/amount-field";
import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { ReactNode, useEffect, useRef, useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import {
  SPENDING_CATEGORIES,
  SPENDING_CATEGORY_LABELS,
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_TYPES,
} from "./category";

type Props = {
  visible: boolean;
  onClose: () => void;
  transaction?: TransactionInterface | null;
  /** Rendered under the sheet title (the quick-add mode switcher). */
  switcher?: ReactNode;
  /** Rendered inside the quick-add popup's own Modal. */
  embedded?: boolean;
};

export function AddTransactionModal({ visible, onClose, transaction, switcher, embedded }: Props) {
  const isEditing = !!transaction;

  const [type, setType] = useState<TransactionType>("expense");
  const [category, setCategory] = useState<SpendingCategory | null>(null);
  const [amount, setAmount] = useState("");
  const [occurredDate, setOccurredDate] = useState<Date | null>(null);
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [taxReliefCategory, setTaxReliefCategory] = useState<TaxReliefCategoryKey | null>(null);
  const [assessmentYear, setAssessmentYear] = useState("");
  // Set only in the "Add" flow, the moment a receipt is attached before the
  // transaction has otherwise been saved — see ensureDraftTransaction below.
  const [draftTransactionId, setDraftTransactionId] = useState<number | null>(null);
  // The same draft, until it is saved. Whichever way the sheet goes away
  // without saving (close, drag down, switching quick-add form), it is deleted.
  const unsavedDraft = useRef<number | null>(null);

  const { mutateAsync: createTransaction, isPending: isCreating } = useCreateTransaction();
  const { mutateAsync: updateTransaction, isPending: isUpdating } = useUpdateTransaction();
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

    setType(transaction?.type ?? "expense");
    setCategory(transaction?.category ?? null);
    setAmount(transaction ? String(transaction.amount) : "");
    setDescription(transaction?.description ?? "");
    setNote(transaction?.note ?? "");
    setNoteOpen(!!transaction?.note);
    setTaxReliefCategory((transaction?.tax_relief_category as TaxReliefCategoryKey | null) ?? null);
    setAssessmentYear(transaction?.assessment_year ? String(transaction.assessment_year) : "");
    setDraftTransactionId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, transaction]);

  const buildData = () => {
    const isoDate = occurredDate ? calendarDateToIso(occurredDate) : null;
    const numericAmount = Number(amount);
    const isExpense = type === "expense";
    const parsedAssessmentYear = Number(assessmentYear);

    return {
      isoDate,
      numericAmount,
      data: {
        type,
        amount: numericAmount,
        occurred_at: isoDate ?? undefined,
        description: description.trim() || null,
        note: note.trim() || null,
        category: isExpense ? category : null,
        tax_relief_category: isExpense ? taxReliefCategory : null,
        assessment_year:
          isExpense && taxReliefCategory && parsedAssessmentYear > 0 ? parsedAssessmentYear : null,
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
        await updateTransaction({ id: transaction.id, data });
      } else if (draftTransactionId != null) {
        // A receipt was already attached, which created this row — finalize it.
        await updateTransaction({ id: draftTransactionId, data });
      } else {
        await createTransaction(data);
      }
      unsavedDraft.current = null;
      haptic.success();
      onClose();
    } catch (err: any) {
      haptic.error();
      showError(err?.response?.data ?? { message: err?.message ?? "Unknown error" });
    }
  };

  const isSaving = isCreating || isUpdating;
  const isoPreview = occurredDate ? calendarDateToIso(occurredDate) : null;
  const isComplete = !!amount && Number(amount) > 0 && !!isoPreview;

  return (
    <SheetHost visible={visible} onClose={onClose} embedded={embedded}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <Sheet
        fill
        title={isEditing ? "Edit transaction" : "Add transaction"}
        onClose={onClose}
        header={isEditing ? undefined : switcher}
        footer={
          <SilverButton
            label={isSaving ? "Saving..." : isEditing ? "Save changes" : "Add transaction"}
            variant="primary"
            full
            disabled={!isComplete || isSaving}
            onPress={handleSave}
          />
        }
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 8 }}
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
        >
          <Text className={labelClass}>Type</Text>
          <ChipStrip
            options={TRANSACTION_TYPES}
            labels={TRANSACTION_TYPE_LABELS}
            value={type}
            onChange={setType}
            resetKey={visible}
            accessibilityLabel="Type"
          />

          {type === "expense" && (
            <View className="mt-4">
              <Text className={labelClass}>Category</Text>
              <ChipStrip
                options={SPENDING_CATEGORIES}
                labels={SPENDING_CATEGORY_LABELS}
                value={category}
                // Tapping the selected category again clears it ("Others" in Reports).
                onChange={(c) => setCategory((prev) => (prev === c ? null : c))}
                allowDeselect
                resetKey={visible}
                accessibilityLabel="Spending category"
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

          <View className="mb-4">
            <Text className={labelClass}>Description (optional)</Text>
            <TextInput
              placeholder="e.g., Salary, Groceries"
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

/**
 * One scrolling line of chips: every option is a single tap, and the strip
 * never unfolds and pushes the form down like a dropdown. Scrolls the selected
 * chip into view whenever the sheet opens.
 */
function ChipStrip<T extends string>({
  options,
  labels,
  value,
  onChange,
  resetKey,
  accessibilityLabel,
  allowDeselect = false,
}: {
  options: T[];
  labels: Record<T, string>;
  value: T | null;
  onChange: (t: T) => void;
  resetKey: unknown;
  accessibilityLabel: string;
  /** Tapping the selected chip calls onChange again (to clear it) instead of doing nothing. */
  allowDeselect?: boolean;
}) {
  const scrollRef = useRef<ScrollView>(null);
  const offsets = useRef<Partial<Record<T, number>>>({});

  useEffect(() => {
    const x = value == null ? 0 : offsets.current[value];
    if (x != null) scrollRef.current?.scrollTo({ x: Math.max(0, x - 24), animated: false });
    // Only on open; scrolling under the user's finger as they pick would fight them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      contentContainerStyle={{ gap: 8 }}
    >
      {options.map((t) => {
        const selected = t === value;
        return (
          <TouchableOpacity
            key={t}
            activeOpacity={PRESSED_OPACITY}
            onLayout={(e) => {
              offsets.current[t] = e.nativeEvent.layout.x;
              // First layout of the selected chip (sheet just opened): bring it into view.
              if (selected && e.nativeEvent.layout.x > 0) {
                scrollRef.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - 24), animated: false });
              }
            }}
            onPress={() => {
              if (selected && !allowDeselect) return;
              haptic.select();
              onChange(t);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={labels[t]}
            className={`min-h-[44px] items-center justify-center rounded-full border px-4 ${
              selected ? "border-verdigris-lt bg-verdigris-deep" : "border-verdigris-deep"
            }`}
          >
            <Text
              maxFontSizeMultiplier={1.3}
              className={`text-[14px] leading-5 ${selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink"}`}
            >
              {labels[t]}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}
