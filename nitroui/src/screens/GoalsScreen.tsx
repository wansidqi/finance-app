import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ScrollViewContent, TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { ErrorState, LoadingRows } from '../components/silver/screen-state'
import { EngravedBar } from '../components/silver/engraved-bar'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { PageAddButton } from '../components/silver/page-add'
import { Plate } from '../components/silver/plate'
import { PullRefreshScroll } from '../components/silver/pull-refresh'
import { ScreenFrame } from '../components/silver/screen-frame'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { VerdictFigure } from '../components/silver/verdict-figure'
import { GoalSheet, goalGlyph } from '../components/goals/goal-sheet'
import { CONTENT_INSET, palette } from '../constants/palette'
import { useFormatRM } from '../hooks/use-format-rm'
import { goBack } from '../hooks/use-destination-nav'
import type { GoalWithProgress } from '../interface/goal'
import { useQueryClient } from '@tanstack/react-query'
import { useGetGoals } from '../services/goal'

// Pixel-exact port of mobile/components/goals/index.tsx ("My savings"):
// a ScrollView of HeroCard, the "Your goals" header + description, then one
// Plate per folder (16px semibold header, count, gold chevron; Unfiled plate
// after the named folders) and completed goals under their own heading.
// Rows mirror mobile's GoalRow exactly (px-[18px] py-[14px] cell, 40px
// ground icon tile, name/percent, 8px ground track with EngravedBar fill,
// amounts line that wraps, ember shortfall line); the whole row taps open
// the edit sheet, which carries complete/reopen, priority move, folder
// editing and delete — mobile keeps all row actions in the sheet.
//
// Rendered as a ScrollView of real Plates (as mobile) rather than List-cell
// plate segments: one continuous gradient/rounded plate per folder, and
// natural text wrapping with auto row heights (the List version truncated
// the amounts line and showed seams between segments).

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/** Mobile shows the target as "Mon YYYY" (en-MY). */
function formatTargetDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

function countLabel(n: number): string {
  return `${n} ${n === 1 ? 'goal' : 'goals'}`
}

/** Mobile groupByFolder: named groups sorted by name, unfiled kept apart. */
function groupByFolder(goals: GoalWithProgress[]): { groups: { folder: string; goals: GoalWithProgress[] }[]; ungrouped: GoalWithProgress[] } {
  const map = new Map<string, GoalWithProgress[]>()
  const ungrouped: GoalWithProgress[] = []
  for (const goal of goals) {
    const folder = goal.folder?.trim()
    if (!folder) {
      ungrouped.push(goal)
      continue
    }
    const group = map.get(folder)
    if (group) group.push(goal)
    else map.set(folder, [goal])
  }
  const groups = Array.from(map.entries())
    .map(([folder, goals]) => ({ folder, goals }))
    .sort((a, b) => a.folder.localeCompare(b.folder))
  return { groups, ungrouped }
}

type FormatRM = (value: number, options?: { decimals?: boolean; alwaysShow?: boolean }) => string

/** Mobile's GoalRow + renderRows cell (px-[18px] py-[14px], hairline between rows). */
function GoalRow({
  goal,
  formatRM,
  isLast,
  onPress,
}: {
  goal: GoalWithProgress
  formatRM: FormatRM
  isLast: boolean
  onPress: () => void
}) {
  const latest = useRef(onPress)
  latest.current = onPress
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])

  const done = goal.status === 'COMPLETED'
  const clamped = Math.max(0, Math.min(1, goal.progress))
  const percent = Math.round(clamped * 100)
  const sourceCount = goal.sources.length
  const dateLabel = goal.target_date ? formatTargetDate(String(goal.target_date)) : null
  const amountsLabel =
    `${formatRM(goal.current)} / ${formatRM(goal.target_amount)}` +
    (!done && sourceCount > 0 ? ` · ${sourceCount} ${sourceCount === 1 ? 'source' : 'sources'}` : '') +
    (!done && sourceCount === 0 ? ' · No source yet' : '') +
    (dateLabel ? ` · by ${dateLabel}` : '')

  return (
    <View layout={{ paddingHorizontal: 18, paddingVertical: 14 }}>
      {!isLast ? (
        <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} style={{ background: palette.hairlineSoft }} />
      ) : null}
      <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 12 }} gestureRecognizers={[tap]}>
        <View
          layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
          style={{ background: palette.ground, cornerRadius: 12 }}
        >
          <SilverIcon name={goalGlyph(goal.icon)} size={20} color={done ? palette.gold : palette.verdigrisLt} />
        </View>
        <View layout={{ flex: 1 }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {goal.name}
            </AppText>
            <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
              {done ? 'Done' : `${percent}%`}
            </AppText>
          </View>
          <View layout={{ height: 8, marginTop: 8, overflow: 'hidden' }} style={{ background: palette.ground, cornerRadius: 4 }}>
            {/* Mobile's ProgressBar floors a started fill at 8px (~2.5% of a track). */}
            <EngravedBar widthPercent={clamped > 0 ? Math.max(clamped * 100, 2.5) : 0} height={8} tone={goal.reached || done ? 'gold' : 'ok'} />
          </View>
          {/* No line limit: mobile wraps this onto a second line when long. */}
          <AppText fontSize={13} lineHeight={18} color={palette.inkSoft} layout={{ marginTop: 6 }}>
            {amountsLabel}
          </AppText>
          {goal.shortfall > 0 ? (
            <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <SilverIcon name="alert-circle-outline" size={14} color={palette.ember} />
              <AppText fontSize={13} lineHeight={18} color={palette.ember} layout={{ flex: 1 }}>
                {`${formatRM(goal.shortfall, { decimals: true })} short of what you reserved`}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  )
}

/** Mobile's folder plate header (min-h-[52px] px-[18px], gold chevron). */
function FolderHeader({
  title,
  count,
  collapsible,
  collapsed,
  onToggle,
}: {
  title: string
  count: number | null
  collapsible: boolean
  collapsed: boolean
  onToggle?: () => void
}) {
  const latest = useRef(onToggle)
  latest.current = onToggle
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current?.()
    return recognizer
  }, [])

  return (
    <View
      layout={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18 }}
      gestureRecognizers={collapsible ? [tap] : undefined}
    >
      <AppText fontWeight="semibold" fontSize={16} lineHeight={24} color={palette.inkBright} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
        {title}
      </AppText>
      {count != null ? (
        <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
          {countLabel(count)}
        </AppText>
      ) : null}
      {collapsible ? (
        <SilverIcon name={collapsed ? 'chevron-forward' : 'chevron-down'} size={16} color={palette.gold} />
      ) : null}
    </View>
  )
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready' }

export function GoalsScreen() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const queryClient = useQueryClient()
  const goalsQuery = useGetGoals()
  const goals = goalsQuery.data ?? []
  const state: LoadState = goalsQuery.isError
    ? { status: 'error', message: goalsQuery.error instanceof Error ? goalsQuery.error.message : String(goalsQuery.error) }
    : goalsQuery.isPending
      ? { status: 'loading' }
      : { status: 'ready' }
  const [showGoalSheet, setShowGoalSheet] = useState(false)
  const [previewSkeleton, setPreviewSkeleton] = useState(false)
  const [editingGoal, setEditingGoal] = useState<GoalWithProgress | null>(null)
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(new Set())

  const active = goals.filter((g) => g.status === 'ACTIVE')
  const completed = goals.filter((g) => g.status === 'COMPLETED')
  const { groups, ungrouped } = groupByFolder(active)
  const saved = active.reduce((s, g) => s + g.current, 0)
  const target = active.reduce((s, g) => s + g.target_amount, 0)
  const shortfall = active.reduce((s, g) => s + g.shortfall, 0)
  const allFoldersCollapsed = groups.length > 0 && groups.every((g) => collapsedFolders.has(g.folder))

  const openAdd = () => {
    setEditingGoal(null)
    setShowGoalSheet(true)
  }
  const openEdit = (g: GoalWithProgress) => {
    setEditingGoal(g)
    setShowGoalSheet(true)
  }
  const toggleFolder = (folder: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      return next
    })
  }
  const toggleAllFolders = () => {
    setCollapsedFolders(allFoldersCollapsed ? new Set() : new Set(groups.map((g) => g.folder)))
  }
  const toggleAllRef = useRef(toggleAllFolders)
  toggleAllRef.current = toggleAllFolders
  const toggleAllTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => toggleAllRef.current()
    return recognizer
  }, [])

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['goals'] })
  }
  const retry = () => {
    void queryClient.resetQueries({ queryKey: ['goals'] })
  }

  const renderRows = (list: GoalWithProgress[]): ReactNode =>
    list.map((g, i) => (
      <GoalRow key={g.id} goal={g} formatRM={formatRM} isLast={i === list.length - 1} onPress={() => openEdit(g)} />
    ))

  return (
    <ScreenFrame
      title="My savings"
      onBack={goBack}
      dock={false}
      devSkeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }}
      right={
        <>
          <IconButton
            icon={hideAmounts ? 'eye-off-outline' : 'eye-outline'}
            label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
            onPress={() => setHideAmounts(!hideAmounts)}
          />
          <PageAddButton label="Add goal" onPress={openAdd} />
        </>
      }
    >
      <PullRefreshScroll onRefresh={() => goalsQuery.refetch()}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
          {state.status === 'loading' || previewSkeleton ? (
            <LoadingRows count={3} />
          ) : state.status === 'error' ? (
            <ErrorState message={state.message} onRetry={retry} />
          ) : (
            <>
              <HeroCard>
                <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                  Saved towards goals
                </AppText>
                <View layout={{ marginTop: 4 }}>
                  <VerdictFigure amount={formatRM(saved)} />
                </View>
                <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
                  {active.length === 0
                    ? 'No active goals yet.'
                    : `of ${formatRM(target)} · ${active.length} active ${active.length === 1 ? 'goal' : 'goals'}`}
                </AppText>
                {shortfall > 0 ? (
                  <AppText fontSize={13} lineHeight={18} color={palette.ember} layout={{ marginTop: 8 }}>
                    {`${formatRM(shortfall, { decimals: true })} you reserved isn't in your accounts anymore.`}
                  </AppText>
                ) : null}
              </HeroCard>

              <View layout={{ marginTop: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
                  Your goals
                </AppText>
                {groups.length > 0 ? (
                  <View layout={{ minHeight: 44, justifyContent: 'center' }} gestureRecognizers={[toggleAllTap]}>
                    <AppText
                      fontWeight="semibold"
                      fontSize={14}
                      lineHeight={20}
                      color={palette.verdigrisLt}
                      numberOfLines={1}
                      iosRenderer="core-text"
                    >
                      {allFoldersCollapsed ? 'Expand all' : 'Collapse all'}
                    </AppText>
                  </View>
                ) : null}
              </View>
              <AppText fontSize={13} lineHeight={18} color={palette.inkSoft} layout={{ marginTop: 4, marginBottom: 12 }}>
                Progress follows your real account balances. Listed by priority: when an account runs short, goals lower in
                this list lose their backing first.
              </AppText>

              {active.length > 0 ? (
                <>
                  {groups.map((group) => {
                    const isCollapsed = collapsedFolders.has(group.folder)
                    return (
                      <View key={group.folder} layout={{ marginBottom: 12 }}>
                        <Plate padded={false}>
                          <FolderHeader
                            title={group.folder}
                            count={group.goals.length}
                            collapsible
                            collapsed={isCollapsed}
                            onToggle={() => toggleFolder(group.folder)}
                          />
                          {!isCollapsed ? renderRows(group.goals) : null}
                        </Plate>
                      </View>
                    )
                  })}

                  {ungrouped.length > 0 ? (
                    <Plate padded={false}>
                      {groups.length > 0 ? (
                        <View layout={{ minHeight: 52, justifyContent: 'center', paddingHorizontal: 18 }}>
                          <AppText fontWeight="semibold" fontSize={16} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
                            Unfiled
                          </AppText>
                        </View>
                      ) : null}
                      {renderRows(ungrouped)}
                    </Plate>
                  ) : null}
                </>
              ) : (
                <Plate>
                  <View layout={{ alignItems: 'flex-start', gap: 16 }}>
                    <AppText fontSize={14} lineHeight={20} color={palette.inkSoft}>
                      Set a target, then reserve money for it from one or more of your accounts.
                    </AppText>
                    <SilverButton label="Add a goal" variant="secondary" onPress={openAdd} />
                  </View>
                </Plate>
              )}

              {completed.length > 0 ? (
                <>
                  <View layout={{ marginTop: 28, marginBottom: 12 }}>
                    <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
                      Completed
                    </AppText>
                  </View>
                  <Plate padded={false}>{renderRows(completed)}</Plate>
                </>
              ) : null}
            </>
          )}
        </ScrollViewContent>
      </PullRefreshScroll>

      <GoalSheet
        visible={showGoalSheet}
        goal={editingGoal}
        onClose={() => setShowGoalSheet(false)}
        onSaved={reload}
      />
    </ScreenFrame>
  )
}
