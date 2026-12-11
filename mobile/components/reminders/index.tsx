import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
import { HeroCard } from "@/components/silver/hero-card";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { Seal } from "@/components/silver/seal";
import { PageAddButton } from "@/components/silver/page-add";
import { SilverButton } from "@/components/silver/silver-button";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { ReminderInterface } from "@/interface/reminder";
import { useDeleteReminder, useGetReminders } from "@/services/reminder";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { AddReminderModal } from "./add-reminder-modal";
import { NotificationTimingCard } from "./notification-timing-card";
import { REMINDER_RECURRENCE_LABELS } from "./reminder-options";
import { RemindersSkeletonLoader } from "./skeleton-loader";

// No "completed" tab — recurring reminders roll to their next cycle on
// their own (see local/reminder-service.ts's advanceOverdueRecurringReminders),
// and a one-time reminder is considered done simply by deleting it.
//
// No separate "overdue" tab either — a recurring reminder is rolled forward
// before it's ever read (so it never actually renders as overdue), and a
// one-time reminder past its date is just as urgent as one due today, so
// both land in "Due Today" (the row's own seal still says "Overdue Xd").
type Tab = "upcoming" | "due_today";

const TABS: { key: Tab; label: string }[] = [
  { key: "upcoming", label: "Upcoming" },
  { key: "due_today", label: "Due Today" },
];

function groupReminders(reminders: ReminderInterface[]) {
  const dueToday: ReminderInterface[] = [];
  const upcoming: ReminderInterface[] = [];

  for (const r of reminders) {
    if (r.status === "ACTIVE" && (r.is_overdue || r.is_due_today)) dueToday.push(r);
    else upcoming.push(r);
  }

  // Nearest to today leads in both tabs: soonest due date first for what's
  // still ahead, and least-overdue (most recent due date) first for what's
  // already passed — furthest away sinks to the bottom either way.
  dueToday.sort((a, b) => new Date(b.next_due_date).getTime() - new Date(a.next_due_date).getTime());
  upcoming.sort((a, b) => new Date(a.next_due_date).getTime() - new Date(b.next_due_date).getTime());

  return { dueToday, upcoming };
}

export function Reminders() {
  const router = useRouter();
  const { data = [], isLoading } = useGetReminders();
  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const loading = isLoading || previewSkeleton;
  const [tab, setTab] = useState<Tab>("upcoming");
  const [modalVisible, setModalVisible] = useState(false);
  const [editingReminder, setEditingReminder] = useState<ReminderInterface | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const { error, isVisible, hideError, showError } = useErrorModal();
  const { mutateAsync: deleteReminder, isPending: isDeleting } = useDeleteReminder();

  const groups = useMemo(() => groupReminders(data), [data]);
  const counts: Record<Tab, number> = {
    upcoming: groups.upcoming.length,
    due_today: groups.dueToday.length,
  };

  const listForTab: Record<Tab, ReminderInterface[]> = {
    upcoming: groups.upcoming,
    due_today: groups.dueToday,
  };

  const activeCount = groups.dueToday.length + groups.upcoming.length;

  const openEdit = (reminder: ReminderInterface) => {
    setEditingReminder(reminder);
    setModalVisible(true);
  };

  const openAdd = () => {
    setEditingReminder(null);
    setModalVisible(true);
  };

  const handleDelete = async () => {
    if (deletingId == null) return;
    try {
      await deleteReminder(deletingId);
      haptic.success();
      setDeletingId(null);
    } catch (err: any) {
      haptic.error();
      showError(err?.response?.data ?? { message: err?.message ?? "Failed to delete reminder" });
    }
  };

  const currentList = listForTab[tab];
  const reduceMotion = useReducedMotion();

  const nextDue = useMemo(() => {
    const active = data.filter((r) => r.status === "ACTIVE");
    if (active.length === 0) return null;
    return active.reduce((a, b) =>
      new Date(a.next_due_date).getTime() <= new Date(b.next_due_date).getTime() ? a : b,
    );
  }, [data]);
  const nextDueDate = nextDue
    ? new Date(nextDue.next_due_date).toLocaleDateString("en-MY", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : null;
  const nextIsUrgent = !!nextDue && (nextDue.is_overdue || nextDue.is_due_today);

  return (
    <ScreenFrame
      title="Reminders"
      onBack={() => router.back()}
      dock={false}
      right={
        <>
          <DevTools>
            <AllDevTools skeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }} />
          </DevTools>
          <PageAddButton label="Add reminder" onPress={openAdd} keepInTab />
        </>
      }
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Headline: the next reminder due. */}
        <HeroCard>
          <Text className="font-sans-medium text-[14px] leading-5 text-ink">Next due</Text>
          {loading ? (
            <RemindersSkeletonLoader part="hero" />
          ) : nextDue ? (
            <View className="mt-2 gap-3">
              <Text className="font-sans-semibold text-[22px] leading-7 text-ink-bright" numberOfLines={1}>
                {nextDue.name}
              </Text>
              {nextIsUrgent && <Seal label={nextDue.is_overdue ? "Overdue" : "Due today"} />}
              <Text className="font-sans text-[14px] leading-5 text-ink">
                {nextDueDate} · {activeCount} active {activeCount === 1 ? "reminder" : "reminders"}
              </Text>
            </View>
          ) : (
            <Text className="mt-2 font-sans text-[14px] leading-5 text-ink">Nothing is scheduled.</Text>
          )}
        </HeroCard>

        <View className="mt-4">
          {loading ? <RemindersSkeletonLoader part="timing" /> : <NotificationTimingCard />}
        </View>

        <Text className="mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">Your reminders</Text>

        <View className="flex-row flex-wrap gap-2 pb-3 pt-3">
          {TABS.map((t) => (
            <TouchableOpacity
              key={t.key}
              onPress={() => {
                if (t.key !== tab) haptic.select();
                setTab(t.key);
              }}
              activeOpacity={PRESSED_OPACITY}
              accessibilityRole="button"
              accessibilityLabel={`${t.label}, ${counts[t.key]}`}
              accessibilityState={{ selected: tab === t.key }}
              className={`min-h-[44px] justify-center rounded-full border px-4 ${
                tab === t.key ? "border-verdigris-lt bg-verdigris-deep" : "border-ink-soft"
              }`}
            >
              <Text
                maxFontSizeMultiplier={1.3}
                className={`text-[14px] leading-5 ${
                  tab === t.key ? "font-sans-semibold text-ink-bright" : "font-sans text-ink"
                }`}
              >
                {t.label}
                {counts[t.key] > 0 ? ` (${counts[t.key]})` : ""}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {loading ? (
          <RemindersSkeletonLoader part="list" />
        ) : currentList.length > 0 ? (
          <Plate>
            {currentList.map((reminder, index) => (
              <ReminderListItem
                key={reminder.id}
                index={index}
                isLast={index === currentList.length - 1}
                reduceMotion={reduceMotion}
                reminder={reminder}
                onPress={() => openEdit(reminder)}
                onDelete={() => setDeletingId(reminder.id)}
              />
            ))}
          </Plate>
        ) : (
          <Plate>
            <View className="items-start gap-4">
              <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                {tab === "upcoming"
                  ? "Reminders you add will appear here."
                  : "Reminders that are due today or overdue will appear here."}
              </Text>
              <SilverButton label="Add a reminder" variant="secondary" onPress={openAdd} />
            </View>
          </Plate>
        )}
      </ScrollView>

      <AddReminderModal
        visible={modalVisible}
        onClose={() => setModalVisible(false)}
        reminder={editingReminder}
      />

      <ConfirmDeleteModal
        visible={deletingId != null}
        title="Delete this reminder?"
        description="This can't be undone. Any scheduled notifications for it will be cancelled."
        onCancel={() => setDeletingId(null)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
      />
    </ScreenFrame>
  );
}

function ReminderListItem({
  reminder,
  index,
  isLast,
  reduceMotion,
  onPress,
  onDelete,
}: {
  reminder: ReminderInterface;
  index: number;
  isLast: boolean;
  reduceMotion: boolean;
  onPress: () => void;
  onDelete: () => void;
}) {
  const { name, note, recurrence, status, next_due_date, days_until_due, notification_mode } = reminder;
  // Only ever set internally (e.g. a liability reminder pauses itself once
  // paid off) — there's no user-facing pause control anymore.
  const isPaused = status === "PAUSED";
  const isOverdue = status === "ACTIVE" && days_until_due < 0;
  const isDueToday = status === "ACTIVE" && days_until_due === 0;

  const dueLabel = new Date(next_due_date).toLocaleDateString("en-MY", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const badgeLabel = isPaused
    ? "Paused"
    : isOverdue
      ? `Overdue ${Math.abs(days_until_due)}d`
      : isDueToday
        ? "Due today"
        : `in ${days_until_due}d`;

  return (
    <Animated.View
      entering={reduceMotion ? undefined : FadeIn.delay(index < 6 ? index * 40 : 0).duration(duration.base).easing(easeOut)}
      layout={reduceMotion ? undefined : LinearTransition.duration(duration.base)}
      className={`${index === 0 ? "pb-[14px]" : "py-[14px]"} ${isLast ? "pb-0" : ""} ${isPaused ? "opacity-60" : ""}`}
      style={isLast ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
    >
      <TouchableOpacity
        onPress={onPress}
        activeOpacity={PRESSED_OPACITY}
        accessibilityRole="button"
        accessibilityLabel={`Edit reminder ${name}, ${badgeLabel}`}
      >
        <View className="flex-row items-start justify-between gap-3">
          <Text className="flex-1 font-sans-semibold text-[15px] leading-5 text-ink">{name}</Text>
          {isOverdue || isDueToday ? (
            <Seal label={badgeLabel} delay={0} />
          ) : (
            <Text maxFontSizeMultiplier={1.3} className="font-sans text-[14px] leading-5 text-ink-soft">
              {badgeLabel}
            </Text>
          )}
        </View>
        <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft">
          {REMINDER_RECURRENCE_LABELS[recurrence]} · Due {dueLabel}
          {recurrence !== "daily" && notification_mode === "custom" ? " · Custom timing" : ""}
        </Text>
        {!!note && (
          <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft" numberOfLines={2}>
            {note}
          </Text>
        )}
      </TouchableOpacity>

      <View className="mt-1 flex-row items-center gap-6">
        <TouchableOpacity
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${name}`}
          hitSlop={4}
          activeOpacity={PRESSED_OPACITY}
          className="min-h-11 flex-row items-center justify-center gap-1.5"
        >
          <Ionicons name="pencil-outline" size={16} color={palette.gold} />
          <Text className="font-sans-semibold text-[14px] leading-5 text-ink">Edit</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={onDelete}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${name}`}
          hitSlop={4}
          activeOpacity={PRESSED_OPACITY}
          className="min-h-11 flex-row items-center justify-center gap-1.5"
        >
          <Ionicons name="trash-outline" size={16} color={palette.ember} />
          <Text className="font-sans-semibold text-[14px] leading-5 text-ember">Delete</Text>
        </TouchableOpacity>
      </View>
    </Animated.View>
  );
}
