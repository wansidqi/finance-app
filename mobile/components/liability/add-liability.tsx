import { calendarDateToIso, DateField, today } from "@/components/date-field";
import { AmountField } from "@/components/silver/amount-field";
import { fieldClass, labelClass } from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";
import { SwitchRow } from "@/components/silver/switch-row";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useCreateLiability } from "@/services/liability";
import { ReactNode, useEffect, useState } from "react";
import {
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { ErrorModal } from "../modal/error-modal";
import { useErrorModal } from "../modal/useErrorModal";

type Props = {
  visible: boolean;
  onClose: () => void;
  onSave?: (item: any) => void;
  /** Rendered under the sheet title (the quick-add mode switcher). */
  switcher?: ReactNode;
  /** Kind preselected each time the sheet opens (default "Debt"). */
  initialCategory?: "Debt" | "Commitment";
};

const KINDS = [
  { value: "Debt", title: "Debt", description: "Has an end date, like a loan or card" },
  { value: "Commitment", title: "Commitment", description: "Open-ended, like rent or takaful" },
] as const;

export function AddDebtModal({ visible, onClose, switcher, initialCategory = "Debt" }: Props) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<"Debt" | "Commitment">(initialCategory);

  useEffect(() => {
    if (visible) setCategory(initialCategory);
  }, [visible, initialCategory]);
  const [totalBalance, setTotalBalance] = useState("");
  const [monthlyPayment, setMonthlyPayment] = useState("");
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderDate, setReminderDate] = useState<Date>(today());
  const { mutateAsync } = useCreateLiability();
  const { error, isVisible, hideError, showError } = useErrorModal();

  const reset = () => {
    setName("");
    setCategory(initialCategory);
    setTotalBalance("");
    setMonthlyPayment("");
    setReminderEnabled(false);
    setReminderDate(today());
  };

  const handleSave = async () => {
    const data = {
      name,
      category: category as "debt" | "commitment" | undefined,
      monthly_payment: Number(monthlyPayment),
      total_balance: totalBalance ? Number(totalBalance) : null,
      reminder_due_date: reminderEnabled ? calendarDateToIso(reminderDate) : undefined,
    };

    try {
      await mutateAsync(data);
      haptic.success();
      onClose();
      // Clear only after a successful save, so a failed save keeps what was typed.
      reset();
    } catch (error: any) {
      haptic.error();
      const apiError = error?.response?.data ?? {
        message: error?.message ?? "Unknown error",
      };
      showError(apiError);
    }
  };

  const isComplete = name && (category === "Commitment" || totalBalance);
  const { height } = useWindowDimensions();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
          <Sheet
            title="Add debt or commitment"
            subtitle="What you owe, and what you pay each month"
            onClose={onClose}
            header={switcher}
            footer={
              <SilverButton
                label="Add obligation"
                variant="primary"
                full
                disabled={!isComplete}
                onPress={handleSave}
              />
            }
          >
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingBottom: 4 }}
              style={{ maxHeight: height * 0.58 }}
              keyboardShouldPersistTaps="handled"
            >
              {/* Kind first: it decides which fields follow. Each option says what it means. */}
              <View className="mb-5">
                <Text className={labelClass}>Type</Text>
                <View className="flex-row gap-2">
                  {KINDS.map((kind) => {
                    const selected = category === kind.value;
                    return (
                      <TouchableOpacity
                        key={kind.value}
                        activeOpacity={PRESSED_OPACITY}
                        onPress={() => {
                          haptic.select();
                          setCategory(kind.value);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${kind.title}. ${kind.description}`}
                        accessibilityState={{ selected }}
                        className={`min-h-[72px] flex-1 justify-center rounded-2xl border px-3.5 py-2.5 ${
                          selected ? "border-verdigris-lt bg-verdigris-deep" : "border-verdigris-deep"
                        }`}
                      >
                        <Text
                          className={`text-[15px] leading-5 ${
                            selected ? "font-sans-semibold text-ink-bright" : "font-sans-medium text-ink"
                          }`}
                        >
                          {kind.title}
                        </Text>
                        <Text
                          className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft"
                          maxFontSizeMultiplier={1.3}
                        >
                          {kind.description}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View className="mb-4">
                <Text className={labelClass}>Name</Text>
                <TextInput
                  placeholder="e.g., Car loan, Credit card"
                  value={name}
                  onChangeText={setName}
                  placeholderTextColor={palette.inkFaint}
                  selectionColor={palette.verdigrisLt}
                  className={fieldClass}
                />
              </View>

              {category === "Debt" && (
                <View className="mb-4">
                  <AmountField label="Total balance" value={totalBalance} onChangeText={setTotalBalance} />
                </View>
              )}

              <View className="mb-5">
                <AmountField label="Monthly payment" value={monthlyPayment} onChangeText={setMonthlyPayment} />
              </View>

              <SwitchRow
                title="Payment reminder"
                description="Be reminded when a payment is due"
                value={reminderEnabled}
                onValueChange={(v) => {
                  haptic.select();
                  setReminderEnabled(v);
                }}
              />
              {reminderEnabled && (
                <View className="mt-3">
                  <Text className={labelClass}>Due date</Text>
                  <DateField value={reminderDate} onChange={setReminderDate} accentColor={palette.verdigrisLt} />
                </View>
              )}
            </ScrollView>
          </Sheet>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
