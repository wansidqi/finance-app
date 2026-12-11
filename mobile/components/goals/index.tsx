import { ConfirmDeleteModal } from "@/components/modal/confirm-delete-modal";
import { ErrorModal } from "@/components/modal/error-modal";
import { useErrorModal } from "@/components/modal/useErrorModal";
import { AllDevTools } from "@/components/dev/all-dev-tools";
import { DevTools } from "@/components/dev/dev-tools";
import { EngravedBar } from "@/components/silver/engraved-bar";
import { HeroCard } from "@/components/silver/hero-card";
import { IconButton } from "@/components/silver/icon-button";
import { PageAddButton } from "@/components/silver/page-add";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { VerdictFigure } from "@/components/silver/verdict-figure";
import { duration, easeOut, haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { useFormatRM } from "@/hooks/use-format-rm";
import { GoalWithProgress } from "@/interface/goal";
import { useDeleteGoal, useGetGoals } from "@/services/goal";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { LayoutChangeEvent, ScrollView, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";
import { goalGlyph } from "./goal-icons";
import { GoalSheet } from "./goal-sheet";
import { GoalsSkeletonLoader } from "./skeleton-loader";

type FolderGroup = { folder: string; goals: GoalWithProgress[] };

// A freeform tag on each goal, grouped client-side rather than a separate folders table —
// the same shape as the vault's folders.
function groupByFolder(goals: GoalWithProgress[]): { groups: FolderGroup[]; ungrouped: GoalWithProgress[] } {
  const map = new Map<string, GoalWithProgress[]>();
  const ungrouped: GoalWithProgress[] = [];
  for (const goal of goals) {
    const folder = goal.folder?.trim();
    if (!folder) {
      ungrouped.push(goal);
      continue;
    }
    if (!map.has(folder)) map.set(folder, []);
    map.get(folder)!.push(goal);
  }
  const groups = Array.from(map.entries())
    .map(([folder, groupGoals]) => ({ folder, goals: groupGoals }))
    .sort((a, b) => a.folder.localeCompare(b.folder));
  return { groups, ungrouped };
}

export function Goals() {
  const router = useRouter();
  const { data: goals = [], isLoading } = useGetGoals();
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM();
  const reduceMotion = useReducedMotion();
  const [previewSkeleton, setPreviewSkeleton] = useState(false);
  const loading = isLoading || previewSkeleton;

  const [sheetVisible, setSheetVisible] = useState(false);
  const [editing, setEditing] = useState<GoalWithProgress | null>(null);
  const [deleting, setDeleting] = useState<GoalWithProgress | null>(null);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const { mutateAsync: deleteGoal, isPending: isDeleting } = useDeleteGoal();
  const { error, isVisible, hideError, showError } = useErrorModal();

  const active = goals.filter((g) => g.status === "ACTIVE");
  const completed = goals.filter((g) => g.status === "COMPLETED");
  const { groups, ungrouped } = groupByFolder(active);
  const saved = active.reduce((s, g) => s + g.current, 0);
  const target = active.reduce((s, g) => s + g.target_amount, 0);
  const shortfall = active.reduce((s, g) => s + g.shortfall, 0);
  const allFoldersCollapsed = groups.length > 0 && groups.every((g) => collapsedFolders.has(g.folder));

  const toggleFolder = (folder: string) => {
    haptic.select();
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  };
  const toggleAllFolders = () => {
    haptic.select();
    setCollapsedFolders(allFoldersCollapsed ? new Set() : new Set(groups.map((g) => g.folder)));
  };

  const openAdd = () => {
    setEditing(null);
    setSheetVisible(true);
  };
  const openEdit = (g: GoalWithProgress) => {
    setEditing(g);
    setSheetVisible(true);
  };

  const handleDelete = async () => {
    if (!deleting) return;
    try {
      await deleteGoal(deleting.id);
      haptic.success();
      setDeleting(null);
    } catch (e: any) {
      haptic.error();
      showError({ message: e?.message ?? "Failed to delete goal" });
    }
  };

  const renderRows = (list: GoalWithProgress[]) => (
    <>
      {list.map((g, i) => (
        <Animated.View
          key={g.id}
          entering={reduceMotion ? undefined : FadeIn.delay(i < 6 ? i * 40 : 0).duration(duration.base).easing(easeOut)}
          layout={reduceMotion ? undefined : LinearTransition.duration(duration.base)}
          className="px-[18px] py-[14px]"
          style={i < list.length - 1 ? { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft } : undefined}
        >
          <GoalRow goal={g} onPress={() => openEdit(g)} />
        </Animated.View>
      ))}
    </>
  );

  const renderList = (list: GoalWithProgress[]) => (
    <Plate padded={false}>{renderRows(list)}</Plate>
  );

  return (
    <ScreenFrame
      title="My savings"
      onBack={() => router.back()}
      dock={false}
      right={
        <View className="flex-row">
          <IconButton
            icon={hideAmounts ? "eye-off-outline" : "eye-outline"}
            label={hideAmounts ? "Show amounts" : "Hide amounts"}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <DevTools>
            <AllDevTools skeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }} />
          </DevTools>
          <PageAddButton label="Add goal" onPress={openAdd} />
        </View>
      }
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <GoalsSkeletonLoader />
        ) : (
        <>
        <HeroCard>
          <Text className="font-sans-medium text-[14px] leading-5 text-ink">Saved towards goals</Text>
          <View className="mt-1">
            <VerdictFigure amount={formatRM(saved)} />
          </View>
          <Text className="mt-1 font-sans text-[14px] leading-5 text-ink">
            {active.length === 0
              ? "No active goals yet."
              : `of ${formatRM(target)} · ${active.length} active ${active.length === 1 ? "goal" : "goals"}`}
          </Text>
          {shortfall > 0 && (
            <Text className="mt-2 font-sans text-[13px] leading-[18px] text-ember">
              {formatRM(shortfall, { decimals: true })}
              {" you reserved isn't in your accounts anymore."}
            </Text>
          )}
        </HeroCard>

        <View className="mt-7 flex-row items-center justify-between">
          <Text className="font-sans-semibold text-[17px] leading-6 text-ink-bright">Your goals</Text>
          {groups.length > 0 && (
            <TouchableOpacity
              onPress={toggleAllFolders}
              accessibilityRole="button"
              accessibilityLabel={allFoldersCollapsed ? "Expand all folders" : "Collapse all folders"}
              className="min-h-[44px] justify-center"
              hitSlop={8}
              activeOpacity={PRESSED_OPACITY}
            >
              <Text className="font-sans-semibold text-[14px] leading-[20px] text-verdigris-lt" maxFontSizeMultiplier={1.3}>
                {allFoldersCollapsed ? "Expand all" : "Collapse all"}
              </Text>
            </TouchableOpacity>
          )}
        </View>
        <Text className="mb-3 mt-1 font-sans text-[13px] leading-[18px] text-ink-soft">
          Progress follows your real account balances. Listed by priority: when an account runs short, goals lower in
          this list lose their backing first.
        </Text>

        {active.length > 0 ? (
          <>
            {groups.map((group) => {
              const isCollapsed = collapsedFolders.has(group.folder);
              return (
                <Animated.View
                  key={group.folder}
                  layout={reduceMotion ? undefined : LinearTransition.duration(duration.base)}
                  className="mb-3"
                >
                  <Plate padded={false}>
                    <TouchableOpacity
                      onPress={() => toggleFolder(group.folder)}
                      accessibilityRole="button"
                      accessibilityLabel={`Folder ${group.folder}, ${group.goals.length} ${group.goals.length === 1 ? "goal" : "goals"}`}
                      className="min-h-[52px] flex-row items-center gap-2 px-[18px]"
                      activeOpacity={PRESSED_OPACITY}
                      accessibilityState={{ expanded: !isCollapsed }}
                    >
                      <Text className="font-sans-semibold text-[16px] leading-6 text-ink-bright">{group.folder}</Text>
                      <Text className="flex-1 font-sans text-[12px] leading-[16px] text-ink-soft" maxFontSizeMultiplier={1.3}>
                        {group.goals.length} {group.goals.length === 1 ? "goal" : "goals"}
                      </Text>
                      <Ionicons
                        name={isCollapsed ? "chevron-forward" : "chevron-down"}
                        size={16}
                        color={palette.gold}
                      />
                    </TouchableOpacity>
                    {!isCollapsed && (
                      <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(duration.base)}>
                        {renderRows(group.goals)}
                      </Animated.View>
                    )}
                  </Plate>
                </Animated.View>
              );
            })}

            {ungrouped.length > 0 && (
              <Plate padded={false}>
                {groups.length > 0 && (
                  <View className="min-h-[52px] justify-center px-[18px]">
                    <Text className="font-sans-semibold text-[16px] leading-6 text-ink-bright">Unfiled</Text>
                  </View>
                )}
                {renderRows(ungrouped)}
              </Plate>
            )}
          </>
        ) : (
          <Plate>
            <View className="items-start gap-4">
              <Text className="font-sans text-[14px] leading-5 text-ink-soft">
                Set a target, then reserve money for it from one or more of your accounts.
              </Text>
              <SilverButton label="Add a goal" variant="secondary" onPress={openAdd} />
            </View>
          </Plate>
        )}

        {completed.length > 0 && (
          <>
            <Text className="mb-3 mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">Completed</Text>
            {renderList(completed)}
          </>
        )}
        </>
        )}
      </ScrollView>

      <GoalSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        goal={editing}
        activeIndex={editing ? active.findIndex((g) => g.id === editing.id) : -1}
        activeCount={active.length}
        onRequestDelete={(g) => {
          setSheetVisible(false);
          setDeleting(g);
        }}
      />

      <ConfirmDeleteModal
        visible={deleting != null}
        title="Delete this goal?"
        description="Its reservations are released. Your account balances don't change."
        onCancel={() => setDeleting(null)}
        onConfirm={handleDelete}
        isLoading={isDeleting}
      />
    </ScreenFrame>
  );
}

function GoalRow({ goal, onPress }: { goal: GoalWithProgress; onPress: () => void }) {
  const { formatRM } = useFormatRM();
  const percent = Math.round(goal.progress * 100);
  const done = goal.status === "COMPLETED";
  const dateLabel = goal.target_date
    ? new Date(goal.target_date).toLocaleDateString("en-MY", { month: "short", year: "numeric" })
    : null;
  const sourceCount = goal.sources.length;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={PRESSED_OPACITY}
      accessibilityRole="button"
      accessibilityLabel={`${goal.name}, ${percent} percent${goal.shortfall > 0 ? ", short" : ""}`}
    >
      <View className="flex-row items-center gap-3">
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.ground,
          }}
        >
          <Ionicons name={goalGlyph(goal.icon)} size={20} color={done ? palette.gold : palette.verdigrisLt} />
        </View>
        <View className="flex-1">
          <View className="flex-row items-center justify-between gap-3">
            <Text className="flex-1 font-sans-semibold text-[15px] leading-5 text-ink" numberOfLines={1}>
              {goal.name}
            </Text>
            <Text
              className="font-sans-semibold text-[14px] leading-5 text-ink"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {done ? "Done" : `${percent}%`}
            </Text>
          </View>
          <ProgressBar progress={goal.progress} tone={goal.reached || done ? "gold" : "ok"} />
          <Text className="mt-1.5 font-sans text-[13px] leading-[18px] text-ink-soft" style={{ fontVariant: ["tabular-nums"] }}>
            {formatRM(goal.current)} / {formatRM(goal.target_amount)}
            {!done && sourceCount > 0 ? ` · ${sourceCount} ${sourceCount === 1 ? "source" : "sources"}` : ""}
            {!done && sourceCount === 0 ? " · No source yet" : ""}
            {dateLabel ? ` · by ${dateLabel}` : ""}
          </Text>
          {goal.shortfall > 0 && (
            <View className="mt-1 flex-row items-center gap-1.5">
              <Ionicons name="alert-circle-outline" size={14} color={palette.ember} />
              <Text className="flex-1 font-sans text-[13px] leading-[18px] text-ember">
                {formatRM(goal.shortfall, { decimals: true })} short of what you reserved
              </Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

function ProgressBar({ progress, tone }: { progress: number; tone: "ok" | "gold" }) {
  const [width, setWidth] = useState(0);
  const fill = Math.max(0, Math.min(1, progress)) * width;
  return (
    <View
      className="mt-2"
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ height: 8, borderRadius: 4, backgroundColor: palette.ground, overflow: "hidden" }}
    >
      {fill > 0 && <EngravedBar width={Math.max(8, fill)} height={8} tone={tone} />}
    </View>
  );
}
