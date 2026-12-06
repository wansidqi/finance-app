import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { HeroCard } from "@/components/silver/hero-card";
import { SeedButton } from "@/components/dev/seed-button";
import { IconButton } from "@/components/silver/icon-button";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { Seal } from "@/components/silver/seal";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { LiabilityInterface } from "@/interface/liability";
import { useGetLiabilities, useUpdateLiabilityById } from "@/services/liability";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, Text, TextInput, TouchableOpacity, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { AddDebtModal } from "./add-liability";
import { LiabilitySkeletonLoader } from "./skeleton-loader";

// Category casing is inconsistent between create ("Commitment") and edit
// ("COMMITMENT") flows, so compare case-insensitively.
const isCommitmentOf = (l: LiabilityInterface) => l.category?.toString().toUpperCase() === "COMMITMENT";
// A debt with no months left is due.
const isDueDebt = (l: LiabilityInterface) => !isCommitmentOf(l) && (l.remaining_month ?? 0) <= 0;

export function Liability() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const { data = [], isLoading } = useGetLiabilities();
  const router = useRouter();

  const [modalVisible, setModalVisible] = useState(false);
  // Only one pay form is open at a time.
  const [payOpenId, setPayOpenId] = useState<number | null>(null);
  const { error, isVisible, hideError, showError } = useErrorModal();

  const handleAddDebt = (newItem: any) => {
    setModalVisible(false);
  };

  const totalAvgMonthlyCommitment = useMemo(
    () => data.reduce((sum, l) => sum + (l.monthly_payment ?? 0), 0),
    [data],
  );

  const totalDebtBalance = useMemo(
    () => data.reduce((sum, l) => sum + (l.total_balance ?? 0), 0),
    [data],
  );

  // A debt that has become due moves to the top, in place, and keeps its seal.
  const debts = useMemo(
    () =>
      data
        .filter((l) => !isCommitmentOf(l))
        .sort(
          (a, b) =>
            Number(isDueDebt(b)) - Number(isDueDebt(a)) || (b.total_balance ?? 0) - (a.total_balance ?? 0),
        ),
    [data],
  );
  const commitments = useMemo(
    () => data.filter(isCommitmentOf).sort((a, b) => (b.monthly_payment ?? 0) - (a.monthly_payment ?? 0)),
    [data],
  );
  const debtsTotal = debts.reduce((sum, l) => sum + (l.total_balance ?? 0), 0);
  const commitmentsTotal = commitments.reduce((sum, l) => sum + (l.monthly_payment ?? 0), 0);
  const debtMax = Math.max(1, ...debts.map((l) => l.total_balance ?? 0)) * 1.15;
  const commitMax = Math.max(1, ...commitments.map((l) => l.monthly_payment ?? 0)) * 1.15;

  const open = (liability: LiabilityInterface) =>
    router.push({ pathname: "/liability/[id]", params: { id: String(liability.id) } });

  return (
    <ScreenFrame
      title="My Liabilities"
      right={
        <>
          <IconButton
            icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
            label={hideAmounts ? "Show amounts" : "Hide amounts"}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <SeedButton kind="liabilities" />
          <IconButton icon="add" label="Add liability" onPress={() => setModalVisible(true)} />
        </>
      }
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />

      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {isLoading ? (
            <View className="pt-4">
              <LiabilitySkeletonLoader />
            </View>
          ) : data.length > 0 ? (
            <View>
              <HeroCard>
                <Text className="font-sans-medium text-[14px] leading-5 text-ink">Total debt</Text>
                <View className="mt-1">
                  <VerdictFigure amount={formatRM(totalDebtBalance, { decimals: true })} />
                </View>
                <Text
                  className="mt-3 font-sans text-[14px] leading-5 text-ink"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {formatRM(totalAvgMonthlyCommitment, { decimals: true })} a month across {data.length}{" "}
                  {data.length === 1 ? "liability" : "liabilities"}
                </Text>
              </HeroCard>

              {debts.length > 0 && (
                <View>
                  <View className="mb-2 mt-7 flex-row items-baseline justify-between">
                    <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Debts</Text>
                    <Text
                      className="font-sans-semibold text-[13px] leading-5 text-ink-soft"
                      style={{ fontVariant: ["tabular-nums"] }}
                    >
                      {formatRM(debtsTotal, { decimals: true })}
                    </Text>
                  </View>
                  <Plate>
                    <MeasureList max={debtMax}>
                      {debts.map((liability, index) => (
                        <LiabilityListItem
                          key={liability.id}
                          index={index}
                          liability={liability}
                          onPress={() => open(liability)}
                          onError={showError}
                          payOpen={payOpenId === liability.id}
                          onTogglePay={() => setPayOpenId(payOpenId === liability.id ? null : liability.id)}
                        />
                      ))}
                    </MeasureList>
                  </Plate>
                </View>
              )}
              {commitments.length > 0 && (
                <View>
                  <View className="mb-2 mt-7 flex-row items-baseline justify-between">
                    <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Commitments</Text>
                    <Text
                      className="font-sans-semibold text-[13px] leading-5 text-ink-soft"
                      style={{ fontVariant: ["tabular-nums"] }}
                    >
                      {formatRM(commitmentsTotal, { decimals: true })}/month
                    </Text>
                  </View>
                  <Plate>
                    <MeasureList max={commitMax}>
                      {commitments.map((liability, index) => (
                        <LiabilityListItem
                          key={liability.id}
                          index={index}
                          liability={liability}
                          onPress={() => open(liability)}
                          onError={showError}
                          payOpen={false}
                          onTogglePay={() => {}}
                        />
                      ))}
                    </MeasureList>
                  </Plate>
                </View>
              )}
            </View>
          ) : (
            <Plate>
              <Text className="font-sans text-[15px] leading-[22px] text-ink-soft">
                No liabilities yet. Debts and monthly commitments you add will appear here.
              </Text>
              <View className="mt-3">
                <SilverButton
                  label="Add a liability"
                  variant="secondary"
                  onPress={() => setModalVisible(true)}
                />
              </View>
            </Plate>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      <AddDebtModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        onSave={handleAddDebt}
      />
    </ScreenFrame>
  );
}

function LiabilityListItem({
  liability,
  onPress,
  onError,
  payOpen,
  onTogglePay,
  index = 0,
}: {
  liability: LiabilityInterface;
  onPress: () => void;
  onError: (error: any) => void;
  payOpen: boolean;
  onTogglePay: () => void;
  index?: number;
}) {
  const { formatRM } = useFormatRM();
  const reduced = useReducedMotion();
  const {
    id,
    name,
    total_balance,
    monthly_payment,
    remaining_month,
    reminder_due_date,
  } = liability;
  const remainingMonths = remaining_month ?? 0;
  const isCommitment = isCommitmentOf(liability);
  const due = !isCommitment && remainingMonths <= 0;

  const [paymentAmount, setPaymentAmount] = useState(
    monthly_payment?.toString() || "",
  );
  const [isPaying, setIsPaying] = useState(false);
  const { mutateAsync: updateLiability } = useUpdateLiabilityById(id);

  const handlePay = async () => {
    const amount = Number(paymentAmount);
    if (!amount || amount <= 0) return;

    const currentBalance = total_balance ?? 0;
    const newBalance = Math.max(0, currentBalance - amount);

    try {
      setIsPaying(true);
      await updateLiability({
        id,
        data: {
          total_balance: newBalance,
          ...(newBalance === 0 ? { status: "INACTIVE" } : {}),
        },
      });
      setPaymentAmount(monthly_payment?.toString() || "");
      haptic.success();
    } catch (err: any) {
      haptic.error();
      onError(
        err?.response?.data ?? { message: err?.message ?? "Payment failed" },
      );
    } finally {
      setIsPaying(false);
    }
  };

  const payDisabled = isPaying || !Number(paymentAmount);

  const categoryLabel = isCommitment ? "Commitment" : "Debt";
  const status = isCommitment
    ? categoryLabel
    : `${categoryLabel} • ${remainingMonths} ${remainingMonths === 1 ? "month" : "months"} left`;
  const monthly = `${formatRM(monthly_payment ?? 0)}/month`;

  return (
    <Animated.View
      entering={
        reduced || index > 5
          ? undefined
          : FadeIn.delay(index * 60).duration(duration.base).easing(easeOut)
      }
      layout={reduced ? undefined : LinearTransition.duration(duration.slow)}
      className="py-1.5"
      style={{ borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={PRESSED_OPACITY}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${status}, ${isCommitment ? monthly : formatRM(total_balance ?? 0)}`}
      >
        <MeasureRow
          label={name}
          status={status}
          value={isCommitment ? (monthly_payment ?? 0) : (total_balance ?? 0)}
          distance={isCommitment ? monthly : due ? "Due" : monthly}
          amount={isCommitment ? undefined : formatRM(total_balance ?? 0, { decimals: true })}
          tone="plain"
          index={index}
        />
        {(due || reminder_due_date) && (
          <View className="mb-1 flex-row items-center gap-3">
            {due && <Seal label="Due" />}
            {reminder_due_date && (
              <View className="flex-row items-center gap-1">
                <Ionicons name="notifications-outline" size={14} color={palette.gold} />
                <Text className="font-sans text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
                  Reminder set
                </Text>
              </View>
            )}
          </View>
        )}
      </TouchableOpacity>

      {!isCommitment && remainingMonths > 0 && (
        <TouchableOpacity
          onPress={onTogglePay}
          disabled={isPaying}
          activeOpacity={PRESSED_OPACITY}
          accessibilityRole="button"
          accessibilityLabel={payOpen ? `Hide payment form for ${name}` : `Make payment for ${name}`}
          className="min-h-11 items-start justify-center"
        >
          <Text className="font-sans-semibold text-[15px] leading-5 underline" style={{ color: palette.gold }}>
            {payOpen ? "Hide" : "Make payment"}
          </Text>
        </TouchableOpacity>
      )}

      {!isCommitment && remainingMonths > 0 && payOpen && (
        <View className="mb-2 mt-2 pt-3" style={{ borderTopWidth: 1, borderTopColor: palette.hairlineSoft }}>
          <View className="mb-1 flex-row items-center justify-between">
            <Text className="font-sans-semibold text-[12px] leading-4 text-ink-soft" maxFontSizeMultiplier={1.3}>
              Make payment
            </Text>
            <TouchableOpacity
              onPress={() => setPaymentAmount(monthly_payment?.toString() || "0")}
              disabled={isPaying}
              activeOpacity={PRESSED_OPACITY}
              accessibilityRole="button"
              accessibilityLabel="Reset payment amount"
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Text className="font-sans-semibold text-[13px] leading-4 underline" style={{ color: palette.gold }}>
                Reset
              </Text>
            </TouchableOpacity>
          </View>
          <TextInput
            value={paymentAmount}
            onChangeText={setPaymentAmount}
            placeholder="Amount (RM)"
            placeholderTextColor={palette.inkFaint}
            keyboardType="decimal-pad"
            editable={!isPaying}
            selectionColor={palette.verdigrisLt}
            className="min-h-[48px] rounded-xl border border-ink-soft bg-ground px-3 font-sans text-[16px] leading-[22px] text-ink"
            style={{ fontVariant: ["tabular-nums"] }}
          />
          <View className="mt-3">
            <SilverButton
              label={isPaying ? "Paying..." : "Pay Now"}
              variant="primary"
              full
              disabled={payDisabled}
              onPress={handlePay}
            />
          </View>
        </View>
      )}
    </Animated.View>
  );
}
