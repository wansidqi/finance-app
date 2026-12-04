import { calendarDateToIso, DateField, isoToCalendarDate, today } from "@/components/date-field";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { ReceiptsSection } from "@/components/transactions/receipts-section";
import { TaxReliefPicker } from "@/components/transactions/tax-relief-picker";
import { TaxReliefCategoryKey } from "@/interface/tax-relief";
import { TransactionInterface, TransactionType } from "@/interface/transaction";
import { useCreateTransaction, useDeleteTransaction, useUpdateTransaction } from "@/services/transaction";
import { boxClass, chipClass, chipTextClass, fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useEffect, useState } from "react";
import { Modal, ScrollView, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { TRANSACTION_TYPE_LABELS, TRANSACTION_TYPES } from "./category";

type Props = {
  visible: boolean;
  onClose: () => void;
  transaction?: TransactionInterface | null;
};

export function AddTransactionModal({ visible, onClose, transaction }: Props) {
  const isEditing = !!transaction;

  const [type, setType] = useState<TransactionType>("expense");
  const [amount, setAmount] = useState("");
  const [occurredDate, setOccurredDate] = useState<Date | null>(null);
  const [description, setDescription] = useState("");
  const [note, setNote] = useState("");
  const [taxReliefCategory, setTaxReliefCategory] = useState<TaxReliefCategoryKey | null>(null);
  const [assessmentYear, setAssessmentYear] = useState("");
  // Set only in the "Add" flow, the moment a receipt is attached before the
  // transaction has otherwise been saved — see ensureDraftTransaction below.
  const [draftTransactionId, setDraftTransactionId] = useState<number | null>(null);

  const { mutateAsync: createTransaction, isPending: isCreating } = useCreateTransaction();
  const { mutateAsync: updateTransaction, isPending: isUpdating } = useUpdateTransaction();
  const { mutateAsync: deleteTransaction } = useDeleteTransaction();
  const { error, isVisible, hideError, showError } = useErrorModal();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();

  useEffect(() => {
    if (!visible) return;

    setOccurredDate(transaction ? isoToCalendarDate(transaction.occurred_at) : today());

    setType(transaction?.type ?? "expense");
    setAmount(transaction ? String(transaction.amount) : "");
    setDescription(transaction?.description ?? "");
    setNote(transaction?.note ?? "");
    setTaxReliefCategory((transaction?.tax_relief_category as TaxReliefCategoryKey | null) ?? null);
    setAssessmentYear(transaction?.assessment_year ? String(transaction.assessment_year) : "");
    setDraftTransactionId(null);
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
        tax_relief_category: isExpense ? taxReliefCategory : null,
        assessment_year:
          isExpense && taxReliefCategory && parsedAssessmentYear > 0 ? parsedAssessmentYear : null,
      },
    };
  };

  // Lazily creates the transaction the first time a receipt is attached
  // during the "Add" flow, so Receipts has a real transaction_id to attach
  // to before the user taps "Add Transaction". Subsequent attaches reuse
  // the same draft id; the final save updates it instead of re-creating it.
  const ensureDraftTransaction = async (): Promise<number> => {
    if (draftTransactionId != null) return draftTransactionId;

    const { isoDate, numericAmount, data } = buildData();
    if (!isoDate || !numericAmount || numericAmount <= 0) {
      throw new Error("Enter an amount and date first, then attach a receipt.");
    }

    const created = await createTransaction(data);
    setDraftTransactionId(created.id);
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
      haptic.success();
      onClose();
    } catch (err: any) {
      haptic.error();
      showError(err?.response?.data ?? { message: err?.message ?? "Unknown error" });
    }
  };

  const handleClose = async () => {
    if (!isEditing && draftTransactionId != null) {
      // Backing out after attaching a receipt but before finalizing — don't
      // leave an orphaned transaction behind (deleteTransaction also cleans
      // up its receipts).
      await deleteTransaction(draftTransactionId).catch(() => {});
    }
    onClose();
  };

  const isSaving = isCreating || isUpdating;
  const isoPreview = occurredDate ? calendarDateToIso(occurredDate) : null;
  const isComplete = !!amount && Number(amount) > 0 && !!isoPreview;

  return (
    <Modal visible={visible} transparent animationType="slide">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={{ paddingTop: insets.top + 24, backgroundColor: palette.scrim }}>
          <Sheet title={isEditing ? "Edit transaction" : "Add transaction"} onClose={handleClose}>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 8 }}
              style={{ maxHeight: windowHeight * 0.68 }}
              keyboardShouldPersistTaps="handled"
            >
              {isEditing ? (
                <ReceiptsSection transactionId={transaction.id} hideUploadButtons />
              ) : (
                <ReceiptsSection transactionId={draftTransactionId} onRequireTransactionId={ensureDraftTransaction} />
              )}

              <View className="mb-4">
                <Text className={labelClass}>
                  Type
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {TRANSACTION_TYPES.map((t) => (
                    <TouchableOpacity activeOpacity={PRESSED_OPACITY}
                      key={t}
                      onPress={() => { haptic.select(); setType(t); }}
                      accessibilityRole="button"
                      accessibilityLabel={TRANSACTION_TYPE_LABELS[t]}
                      accessibilityState={{ selected: type === t }}
                      className={`${chipClass(type === t)} flex-none`}
                    >
                      <Text
                        className={chipTextClass(type === t)}
                      >
                        {TRANSACTION_TYPE_LABELS[t]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              <View className="mb-4">
                <Text className={labelClass}>
                  Amount (RM)
                </Text>
                <View className={boxClass}>
                  <Text className="mr-2 font-sans-semibold text-[15px] leading-[22px] text-ink-soft">RM</Text>
                  <TextInput
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    value={amount}
                    onChangeText={setAmount}
                    placeholderTextColor={palette.inkFaint}
                    className="flex-1 font-sans text-[15px] leading-[22px] text-ink"
                    style={{ fontVariant: ["tabular-nums"] }}
                  />
                </View>
              </View>

              <View className="mb-4">
                <Text className={labelClass}>
                  Date
                </Text>
                <DateField value={occurredDate} onChange={setOccurredDate} accentColor={palette.gold} />
              </View>

              <View className="mb-4">
                <Text className={labelClass}>
                  Description (optional)
                </Text>
                <TextInput
                  placeholder="e.g., Salary, Groceries"
                  value={description}
                  onChangeText={setDescription}
                  placeholderTextColor={palette.inkFaint}
                  className={`${fieldClass} focus:border-gold`}
                />
              </View>

              <View className="mb-6">
                <Text className={labelClass}>
                  Note (optional)
                </Text>
                <TextInput
                  placeholder="Any extra detail"
                  value={note}
                  onChangeText={setNote}
                  placeholderTextColor={palette.inkFaint}
                  className={`${fieldClass} focus:border-gold`}
                />
              </View>

              {type === "expense" && (
                <TaxReliefPicker
                  categoryKey={taxReliefCategory}
                  assessmentYear={assessmentYear}
                  onChangeCategory={(key) => {
                    setTaxReliefCategory(key);
                    if (key && !assessmentYear) setAssessmentYear(String(new Date().getFullYear()));
                  }}
                  onChangeAssessmentYear={setAssessmentYear}
                />
              )}

              <View className="gap-3">
                <SilverButton
                  label={isSaving ? "Saving..." : isEditing ? "Save changes" : "Add transaction"}
                  variant="primary"
                  full
                  disabled={!isComplete || isSaving}
                  onPress={handleSave}
                />
                <SilverButton label="Cancel" variant="secondary" full onPress={handleClose} />
              </View>
            </ScrollView>
          </Sheet>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
