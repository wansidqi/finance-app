import { BooleanRenderer } from "@/components/BooleanRenderer";
import { MoneyInput } from "@/components/silver/money-input";
import { calendarDateToIso, DateField, isoToCalendarDate, today } from "@/components/date-field";
import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { MeasureList, MeasureRow } from "@/components/silver/measure";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { LiabilityInterface } from "@/interface/liability";
import {
  useDeleteLiability,
  useGetLiabilitiesById,
  usePayLiability,
  useUpdateLiabilityById,
} from "@/services/liability";
import { PayFromDropdown } from "@/components/liability/pay-from";
import { Ionicons } from "@expo/vector-icons";
import { useDestinationNav } from "@/hooks/use-destination-nav";
import { useLocalSearchParams } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
import { LiabilityDetailSkeletonLoader } from "@/components/liability/detail-skeleton-loader";
import {
  Animated,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import Reanimated, { FadeIn, useReducedMotion } from "react-native-reanimated";

const CATEGORIES = ["DEBT", "COMMITMENT"];

export default function LiabilityDetailPage() {
  const { id } = useLocalSearchParams();
  const nav = useDestinationNav();
  const { data: liability, isLoading } = useGetLiabilitiesById(id as string);
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();

  const [previewSkeleton, setPreviewSkeleton] = useState(false);

  if (!id) return null;

  const goBack = nav.back;

  const headerRight = (
    <>
      <IconButton
        icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
        label={hideAmounts ? "Show amounts" : "Hide amounts"}
        onPress={() => setHideAmounts(!hideAmounts)}
      />
      <DevTools>
        <AllDevTools skeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }} />
      </DevTools>
    </>
  );

  if (isLoading || previewSkeleton)
    return (
      <ScreenFrame title="Liability Details" onBack={goBack} dock={false} right={headerRight}>
        <KeyboardAvoidingView behavior="padding" className="flex-1">
          <ScrollView
            contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
            showsVerticalScrollIndicator={false}          >
            <LiabilityDetailSkeletonLoader />
          </ScrollView>
        </KeyboardAvoidingView>
      </ScreenFrame>
    );

  if (!liability)
    return (
      <ScreenFrame title="Liability Details" onBack={goBack} dock={false}>
        <View className="flex-1 items-center justify-center px-4">
          <Text className="font-sans text-[15px] leading-[22px] text-ink-soft">
            Liability not found
          </Text>
        </View>
      </ScreenFrame>
    );

  const isCommitment = liability.category?.toString().toUpperCase() === "COMMITMENT";
  const monthsLeft = liability.remaining_month;

  return (
    <ScreenFrame
      title="Liability Details"
      onBack={goBack}
      dock={false}
      right={headerRight}
    >
      <KeyboardAvoidingView behavior="padding" className="flex-1">
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
        >
          <HeroCard>
            {!isCommitment ? (
              <>
                <Text className="font-sans-medium text-[14px] leading-5 text-ink">Total balance</Text>
                <View className="mt-1">
                  <VerdictFigure amount={formatRM(liability.total_balance ?? 0)} />
                </View>
                {monthsLeft !== undefined && (
                  <Text
                    className="mt-3 font-sans text-[14px] leading-5 text-ink"
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {liability.name}, {monthsLeft} {monthsLeft === 1 ? "month" : "months"} left
                  </Text>
                )}
              </>
            ) : (
              <>
                <Text className="font-sans-medium text-[14px] leading-5 text-ink">Monthly commitment</Text>
                <View className="mt-1">
                  <VerdictFigure amount={formatRM(liability.monthly_payment ?? 0)} />
                </View>
                <Text
                  className="mt-3 font-sans text-[14px] leading-5 text-ink"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {liability.name}, a commitment of {formatRM(liability.monthly_payment ?? 0)} a month
                </Text>
              </>
            )}
          </HeroCard>
          <LiabilityCard {...liability} />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenFrame>
  );
}

const inputClass =
  "min-h-[48px] rounded-xl border border-ink-soft bg-ground px-3 py-2 font-sans text-[16px] leading-[22px] text-ink";

const ruleStyle = { borderTopWidth: 1, borderTopColor: palette.hairlineSoft } as const;

// Focal moment: how much of the remaining balance one monthly payment covers,
// shown as a bar that measures out once on mount and eases on change.
function RepaymentBar({ balance, payment }: { balance: number; payment: number }) {
  const { formatRM } = useFormatRM();
  const ratio = balance > 0 ? Math.min(1, Math.max(0, payment / balance)) : 0;
  const pct = Math.round(ratio * 100);

  return (
    <MeasureList max={1}>
      <MeasureRow
        label="Monthly payment"
        amount={formatRM(payment, { decimals: true })}
        status={`${pct}% of balance`}
        value={ratio}
        distance={`${pct}%`}
        tone="plain"
      />
    </MeasureList>
  );
}

export function LiabilityCard(liability: LiabilityInterface) {
  const { formatRM } = useFormatRM();
  const reduced = useReducedMotion();
  const {
    category,
    id,
    name,
    total_balance,
    monthly_payment,
    remaining_month,
    reminder_due_date,
    reminder_status,
  } = liability;

  // Category casing is inconsistent between create ("Commitment") and edit
  // ("COMMITMENT") flows, so compare case-insensitively.
  const isCommitment = category?.toString().toUpperCase() === "COMMITMENT";

  const [paymentAmount, setPaymentAmount] = useState(
    monthly_payment?.toString() || "",
  );
  const [isPaying, setIsPaying] = useState(false);
  const [showPay, setShowPay] = useState(true);
  const [isEdit, setIsEdit] = useState(false);
  const editAnimRef = useRef(new Animated.Value(0)).current;
  const [editLiability, setEditLiability] = useState<
    Partial<LiabilityInterface>
  >({
    category,
    name,
    total_balance,
    monthly_payment,
  });

  // Raw text, not parsed to Number, while typing — a controlled input bound
  // to a parsed numeric value snaps "10." back to "10" the instant the
  // decimal point is typed, since (10).toString() drops it. Only converted
  // to a number at save time.
  const [totalBalanceText, setTotalBalanceText] = useState(
    total_balance?.toString() ?? "",
  );
  const [monthlyPaymentText, setMonthlyPaymentText] = useState(
    monthly_payment?.toString() ?? "",
  );

  const [reminderEnabled, setReminderEnabled] = useState(!!reminder_due_date);
  const [reminderDate, setReminderDate] = useState<Date>(
    reminder_due_date ? isoToCalendarDate(reminder_due_date) : today(),
  );

  const { mutateAsync: updateLiability } = useUpdateLiabilityById(id);
  const { mutateAsync: payLiability } = usePayLiability(id);
  const [payFrom, setPayFrom] = useState<number | null | undefined>(liability.pay_from_asset_id ?? undefined);
  const { mutateAsync: deleteLiability } = useDeleteLiability(id);

  const { error, isVisible, hideError, showError } = useErrorModal();

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Settled state: one plain line confirms what happened.
  const [settledMsg, setSettledMsg] = useState<string | null>(null);
  const settledOnce = (msg: string) => {
    haptic.success();
    setSettledMsg(msg);
  };
  useEffect(() => {
    if (!settledMsg) return;
    const t = setTimeout(() => setSettledMsg(null), 2500);
    return () => clearTimeout(t);
  }, [settledMsg]);

  useEffect(() => {
    Animated.timing(editAnimRef, {
      toValue: isEdit ? 1 : 0,
      duration: 200,
      useNativeDriver: false,
    }).start();
  }, [isEdit]);

  const handlePay = async (amount: number) => {
    if (!amount || amount <= 0) return;

    try {
      setIsPaying(true);
      if (payFrom === undefined) return;
      await payLiability({ amount, assetId: payFrom });
      setPaymentAmount(monthly_payment?.toString() || "");
      setShowPay(false);
      settledOnce("Payment recorded in Activity");
    } catch (error: any) {
      haptic.error();
      showError(
        error?.response?.data ?? {
          message: error?.message ?? "Payment failed",
        },
      );
    } finally {
      setIsPaying(false);
    }
  };

  const handleSave = async () => {
    try {
      await updateLiability({
        id,
        data: {
          ...editLiability,
          total_balance: totalBalanceText.trim() ? Number(totalBalanceText) : null,
          monthly_payment: monthlyPaymentText.trim() ? Number(monthlyPaymentText) : 0,
          reminder_due_date: reminderEnabled ? calendarDateToIso(reminderDate) : null,
        },
      });
      setIsEdit(false);
      settledOnce("Changes saved");
    } catch (error: any) {
      haptic.error();
      const apiError = error?.response?.data ?? {
        message: error?.message ?? "Unknown error",
      };
      showError(apiError);
    }
  };

  const handleDelete = async () => {
    try {
      setIsDeleting(true);
      await deleteLiability();
      haptic.success();
      setShowDeleteConfirm(false);
      // optionally navigate back after deletion
      // router.back();
    } catch (err: any) {
      haptic.error();
      showError(
        err?.response?.data ?? { message: err?.message ?? "Delete failed" },
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const payDisabled = isPaying || !Number(paymentAmount) || payFrom === undefined;

  const chip = (selected: boolean) =>
    `min-h-[44px] flex-1 items-center justify-center rounded-full border px-4 ${
      selected ? "border-verdigris-lt bg-verdigris-deep" : "border-ink-soft"
    }`;
  const chipText = (selected: boolean) =>
    `text-center text-[14px] leading-5 ${
      selected ? "font-sans-semibold text-ink-bright" : "font-sans text-ink"
    }`;

  return (
    <Animated.View
      style={{
        opacity: editAnimRef.interpolate({
          inputRange: [0, 1],
          outputRange: [1, 1],
        }),
      }}
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      <ConfirmDeleteModal
        title="Delete Liability"
        description="Are you sure you want to delete this liability? This action cannot be undone."
        visible={showDeleteConfirm}
        onCancel={() => setShowDeleteConfirm(false)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
      />

      <View className="pt-6">
        {settledMsg && (
          <Reanimated.Text
            entering={reduced ? undefined : FadeIn}
            className="mb-3 font-sans text-[14px] leading-5 text-verdigris-lt"
          >
            {settledMsg}
          </Reanimated.Text>
        )}

        <Plate>
          {/* Category + Edit/Delete Buttons */}
          <View className="flex-row items-center justify-between">
            <BooleanRenderer
              condition={isEdit}
              editOn={
                <View className="flex-1 flex-row gap-2">
                  {CATEGORIES.map((item) => {
                    const selected = editLiability.category === item;
                    return (
                      <TouchableOpacity
                        key={item}
                        activeOpacity={PRESSED_OPACITY}
                        accessibilityRole="button"
                        accessibilityLabel={item === "DEBT" ? "Debt" : "Commitment"}
                        accessibilityState={{ selected }}
                        onPress={() => {
                          haptic.select();
                          setEditLiability({
                            ...editLiability,
                            category: item as any,
                          });
                        }}
                        className={chip(selected)}
                      >
                        <Text className={chipText(selected)}>{item === "DEBT" ? "Debt" : "Commitment"}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              }
              editOff={
                <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                  {category?.toString().toUpperCase() === "COMMITMENT" ? "Commitment" : "Debt"}
                </Text>
              }
            />

            <View className="flex-row">
              <TouchableOpacity
                onPress={() => setIsEdit(!isEdit)}
                hitSlop={4}
                activeOpacity={PRESSED_OPACITY}
                accessibilityRole="button"
                accessibilityLabel={isEdit ? "Finish editing" : "Edit liability"}
                className="ml-1 h-11 w-11 items-center justify-center"
              >
                <Ionicons name={isEdit ? "checkmark" : "pencil"} size={20} color={palette.gold} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowDeleteConfirm(true)}
                hitSlop={4}
                activeOpacity={PRESSED_OPACITY}
                accessibilityRole="button"
                accessibilityLabel="Delete liability"
                className="ml-1 h-11 w-11 items-center justify-center"
              >
                <Ionicons name="trash-outline" size={20} color={palette.ember} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Name */}
          <View className="mb-4 mt-1">
            <BooleanRenderer
              condition={isEdit}
              editOff={
                <Text className="font-sans-semibold text-[15px] leading-5 text-ink">{name}</Text>
              }
              editOn={
                <View>
                  <Text className="mb-1 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                    Name
                  </Text>
                  <TextInput
                    value={editLiability.name || ""}
                    onChangeText={(text) =>
                      setEditLiability({ ...editLiability, name: text })
                    }
                    className={inputClass}
                    selectionColor={palette.verdigrisLt}
                  />
                </View>
              }
            />
          </View>

          {/* Repayment progress (debt); the balance figure sits in the hero card */}
          {!isCommitment && !isEdit && (
            <View className="pb-2 pt-4" style={ruleStyle}>
              <RepaymentBar balance={total_balance ?? 0} payment={monthly_payment ?? 0} />
            </View>
          )}

          {/* Total balance (edit only; the figure sits in the hero card) */}
          {!isCommitment && isEdit && (
            <View className="mb-4">
              <Text className="mb-1 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                Total balance (RM)
              </Text>
              <MoneyInput
                value={totalBalanceText}
                onChangeText={setTotalBalanceText}
                className={inputClass}
                selectionColor={palette.verdigrisLt}
                style={{ fontVariant: ["tabular-nums"] }}
              />
            </View>
          )}

          {/* Monthly payment, beside months left when viewing a debt. */}
          <View className="flex-row pb-4 pt-4" style={ruleStyle}>
            <View className="flex-1">
              <Text className="mb-1 font-sans text-[14px] leading-5 text-ink-soft">
                Monthly payment
              </Text>
              <BooleanRenderer
                condition={isEdit}
                editOff={
                  <Text
                    className="font-sans-semibold text-[15px] leading-5 text-ink"
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {formatRM(monthly_payment ?? 0)}
                  </Text>
                }
                editOn={
                  <MoneyInput
                    value={monthlyPaymentText}
                    onChangeText={setMonthlyPaymentText}
                    className={inputClass}
                    selectionColor={palette.verdigrisLt}
                    style={{ fontVariant: ["tabular-nums"] }}
                  />
                }
              />
            </View>
            {!isCommitment && !isEdit && remaining_month !== undefined && (
              <>
                <View style={{ width: 1, backgroundColor: palette.hairlineSoft, marginVertical: 2 }} />
                <View className="flex-1 pl-4">
                  <Text className="mb-1 font-sans text-[14px] leading-5 text-ink-soft">
                    Payment commitment
                  </Text>
                  <Text
                    className="font-sans-semibold text-[15px] leading-5 text-ink"
                    style={{ fontVariant: ["tabular-nums"] }}
                  >
                    {remaining_month} {remaining_month === 1 ? "month left" : "months left"}
                  </Text>
                  <Text
                    className="mt-0.5 font-sans text-[12px] leading-4 text-ink-soft"
                    style={{ fontVariant: ["tabular-nums"] }}
                    maxFontSizeMultiplier={1.3}
                  >
                    {Math.round((remaining_month ?? 0) / 12)} yr
                    {(remaining_month ?? 0) > 12 ? "s" : ""}
                  </Text>
                </View>
              </>
            )}
          </View>

          {/* While editing, the commitment stays visible as its own row. */}
          {!isCommitment && isEdit && remaining_month !== undefined && (
            <View
              className="flex-row items-baseline justify-between pb-4 pt-4"
              style={ruleStyle}
            >
              <View>
                <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                  Payment commitment
                </Text>
                <Text
                  className="mt-1 font-sans-semibold text-[15px] leading-5 text-ink"
                  style={{ fontVariant: ["tabular-nums"] }}
                >
                  {remaining_month} {remaining_month === 1 ? "month left" : "months left"}
                </Text>
              </View>
              <Text
                className="font-sans text-[12px] leading-4 text-ink-soft"
                style={{ fontVariant: ["tabular-nums"] }}
                maxFontSizeMultiplier={1.3}
              >
                {Math.round((remaining_month ?? 0) / 12)} yr
                {(remaining_month ?? 0) > 12 ? "s" : ""}
              </Text>
            </View>
          )}

          {/* Payment Reminder (optional) */}
          {(isEdit || reminder_due_date) && (
            <View className="pb-4 pt-4" style={ruleStyle}>
              <BooleanRenderer
                condition={isEdit}
                editOff={
                  reminder_due_date ? (
                    <View className="flex-row items-center gap-2">
                      <Ionicons name="notifications-outline" size={16} color={palette.gold} />
                      <Text className="font-sans text-[14px] leading-5 text-ink">
                        Reminder due {new Date(reminder_due_date).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                        {reminder_status === "PAUSED" ? " (paused)" : ""}
                      </Text>
                    </View>
                  ) : null
                }
                editOn={
                  <>
                    <Text className="mb-2 font-sans-semibold text-[12px] leading-4 text-ink-soft">
                      Payment reminder
                    </Text>
                    <View className="mb-2 flex-row gap-2">
                      {[
                        { label: "No Reminder", value: false },
                        { label: "Remind Me", value: true },
                      ].map((opt) => {
                        const selected = reminderEnabled === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.label}
                            activeOpacity={PRESSED_OPACITY}
                            accessibilityRole="button"
                            accessibilityLabel={opt.label}
                            accessibilityState={{ selected }}
                            onPress={() => {
                              haptic.select();
                              setReminderEnabled(opt.value);
                            }}
                            className={chip(selected)}
                          >
                            <Text className={chipText(selected)}>{opt.label}</Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    {reminderEnabled && (
                      <DateField
                        value={reminderDate}
                        onChange={setReminderDate}
                        accentColor={palette.verdigrisLt}
                      />
                    )}
                  </>
                }
              />
            </View>
          )}

          {/* Make Payment */}
          {!isEdit && !showPay && (
            <View className="pt-4" style={ruleStyle}>
              <SilverButton label="Make another payment" variant="secondary" full onPress={() => setShowPay(true)} />
            </View>
          )}
          {!isEdit && showPay && (
            <View className="pt-4" style={ruleStyle}>
              <Text className="mb-3 font-sans-semibold text-[15px] leading-5 text-ink">
                Make payment
              </Text>
              <View className="gap-2">
                <PayFromDropdown value={payFrom} onChange={setPayFrom} />
                <View className="flex-row items-center gap-2">
                  <MoneyInput
                    value={paymentAmount}
                    onChangeText={setPaymentAmount}
                    placeholder="Amount (RM)"
                    placeholderTextColor={palette.inkFaint}
                    editable={!isPaying}
                    selectionColor={palette.verdigrisLt}
                    className={`flex-1 ${inputClass}`}
                    style={{ fontVariant: ["tabular-nums"] }}
                  />
                  <SilverButton
                    label={isPaying ? "Paying..." : "Pay Now"}
                    variant="primary"
                    disabled={payDisabled}
                    onPress={() => handlePay(Number(paymentAmount))}
                  />
                </View>
              </View>
            </View>
          )}
          {isEdit && (
            <View className="flex-row gap-3 pt-4" style={ruleStyle}>
              <View className="flex-1">
                <SilverButton
                  label="Cancel"
                  variant="secondary"
                  full
                  onPress={() => setIsEdit(false)}
                />
              </View>
              <View className="flex-1">
                <SilverButton label="Save" variant="primary" full onPress={handleSave} />
              </View>
            </View>
          )}
        </Plate>
      </View>
    </Animated.View>
  );
}
