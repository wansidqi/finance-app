import { calendarDateToIso, DateField, today } from "@/components/date-field";
import {
  boxClass,
  chipClass,
  chipTextClass,
  fieldClass,
  hintClass,
  labelClass,
} from "@/components/silver/field-styles";
import { Sheet } from "@/components/silver/sheet";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { useCreateLiability } from "@/services/liability";
import { useState } from "react";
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
  onSave: (item: any) => void;
};

export function AddDebtModal({ visible, onClose, onSave }: Props) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState<"Debt" | "Commitment">("Debt");
  const [totalBalance, setTotalBalance] = useState("");
  const [monthlyPayment, setMonthlyPayment] = useState("");
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderDate, setReminderDate] = useState<Date>(today());
  const { mutateAsync } = useCreateLiability();
  const { error, isVisible, hideError, showError } = useErrorModal();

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
    } catch (error: any) {
      haptic.error();
      const apiError = error?.response?.data ?? {
        message: error?.message ?? "Unknown error",
      };
      showError(apiError);
    }

    setName("");
    setCategory("Debt");
    setTotalBalance("");
    setMonthlyPayment("");
    setReminderEnabled(false);
    setReminderDate(today());
  };

  const isComplete = name && (category === "Commitment" || totalBalance);
  const { height } = useWindowDimensions();

  return (
    <Modal visible={visible} transparent animationType="slide">
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <View className="flex-1 justify-end" style={{ backgroundColor: palette.scrim }}>
          <Sheet
            title="Add debt or commitment"
            subtitle="Manage your financial obligations"
            onClose={onClose}
          >
                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={{ paddingBottom: 4 }}
                  style={{ maxHeight: height * 0.62 }}
                  keyboardShouldPersistTaps="handled"
                >
                  {/* Name Input */}
                  <View className="mb-4">
                    <Text className={labelClass}>Name</Text>
                    <TextInput
                      placeholder="e.g., Car Loan, Credit Card"
                      value={name}
                      onChangeText={setName}
                      placeholderTextColor={palette.inkFaint}
                      selectionColor={palette.verdigrisLt}
                      className={fieldClass}
                    />
                  </View>

                  {/* Category toggle */}
                  <View className="mb-4">
                    <Text className={labelClass}>Category</Text>
                    <View className="flex-row gap-2">
                      {["Debt", "Commitment"].map((type) => (
                        <TouchableOpacity
                          key={type}
                          activeOpacity={PRESSED_OPACITY}
                          onPress={() => {
                            haptic.select();
                            setCategory(type as any);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={type}
                          accessibilityState={{ selected: category === type }}
                          className={chipClass(category === type)}
                        >
                          <Text className={chipTextClass(category === type)}>{type}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  {category === "Debt" && (
                    <View className="mb-4">
                      <Text className={labelClass}>Total balance (RM)</Text>
                      <View className={boxClass}>
                        <Text className="mr-2 font-sans text-[16px] leading-[22px] text-ink-soft">
                          RM
                        </Text>
                        <TextInput
                          placeholder="0.00"
                          keyboardType="decimal-pad"
                          value={totalBalance}
                          onChangeText={setTotalBalance}
                          placeholderTextColor={palette.inkFaint}
                          selectionColor={palette.verdigrisLt}
                          className="flex-1 font-sans text-[16px] leading-[22px] text-ink"
                          style={{ fontVariant: ["tabular-nums"] }}
                        />
                      </View>
                    </View>
                  )}

                  {/* Monthly Payment Input */}
                  <View className="mb-4">
                    <Text className={labelClass}>Monthly payment (RM)</Text>
                    <View className={boxClass}>
                      <Text className="mr-2 font-sans text-[16px] leading-[22px] text-ink-soft">
                        RM
                      </Text>
                      <TextInput
                        placeholder="0.00"
                        keyboardType="decimal-pad"
                        value={monthlyPayment}
                        onChangeText={setMonthlyPayment}
                        placeholderTextColor={palette.inkFaint}
                        selectionColor={palette.verdigrisLt}
                        className="flex-1 font-sans text-[16px] leading-[22px] text-ink"
                        style={{ fontVariant: ["tabular-nums"] }}
                      />
                    </View>
                  </View>

                  {/* Payment Reminder (optional) */}
                  <View className="mb-4">
                    <Text className={labelClass}>Payment reminder (optional)</Text>
                    <View className="flex-row gap-2">
                      {[
                        { label: "No Reminder", value: false },
                        { label: "Remind Me", value: true },
                      ].map((opt) => (
                        <TouchableOpacity
                          key={opt.label}
                          activeOpacity={PRESSED_OPACITY}
                          onPress={() => {
                            haptic.select();
                            setReminderEnabled(opt.value);
                          }}
                          accessibilityRole="button"
                          accessibilityLabel={opt.label}
                          accessibilityState={{ selected: reminderEnabled === opt.value }}
                          className={chipClass(reminderEnabled === opt.value)}
                        >
                          <Text className={chipTextClass(reminderEnabled === opt.value)}>{opt.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {reminderEnabled && (
                      <View className="mt-3">
                        <Text className={labelClass}>Due date</Text>
                        <DateField
                          value={reminderDate}
                          onChange={setReminderDate}
                          accentColor={palette.verdigrisLt}
                        />
                      </View>
                    )}
                  </View>

                  {/* Info */}
                  <Text
                    className={`mb-6 ${hintClass}`}
                    maxFontSizeMultiplier={1.3}
                  >
                    {category === "Debt"
                      ? "Debt obligations with a specific end date"
                      : "Open-ended commitments with flexible terms"}
                  </Text>

                  {/* Actions */}
                  <View className="gap-3">
                    <SilverButton
                      label="Add Obligation"
                      variant="primary"
                      full
                      disabled={!isComplete}
                      onPress={handleSave}
                    />
                    <SilverButton label="Cancel" variant="secondary" full onPress={onClose} />
                  </View>
                </ScrollView>
          </Sheet>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
