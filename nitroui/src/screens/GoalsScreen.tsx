import { useEffect, useRef, useState } from 'react'
import { List, ListDataSource, ScrollView, ScrollViewContent, TapGestureRecognizer, View, type ListRenderers } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { ErrorState, LoadingRows } from '../components/silver/screen-state'
import { EngravedBar } from '../components/silver/engraved-bar'
import { HeroCard } from '../components/silver/hero-card'
import { IconButton } from '../components/silver/icon-button'
import { PageAddButton } from '../components/silver/page-add'
import { Plate } from '../components/silver/plate'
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
import { useCompleteGoal, useGetGoals, useMoveGoal, useMoveGoalToFolder, useReopenGoal } from '../services/goal'

// Pixel-exact port of mobile/components/goals/index.tsx ("My savings"):
// HeroCard, "Your goals" header + description, one plate per folder
// (16px semibold header, count, gold chevron; Unfiled plate after the named
// folders), completed goals under their own heading. Goal rows: 40px ground
// icon tile, name/percent, 8px ground track with EngravedBar fill, one
// amounts line, ember shortfall line.
// Divergences (round-3 nitro additions kept, mobile carries them in its
// goal sheet instead): per-row Complete/Reopen pill, priority up/down
// arrows, and the folder-picker label in a trailing column; row tap opens
// the edit sheet as in mobile. Plates are List-cell segments (gradient on
// the first segment, solid plate after), as on CommitmentsScreen.

type PlatePos = 'first' | 'middle' | 'last' | 'single'

type HeroData = { savedLabel: string; subLabel: string; shortfallLabel: string | null }
type HeaderData = { toggleLabel: string | null }
type FolderHeaderData = {
  folder: string
  countLabel: string | null
  collapsible: boolean
  isCollapsed: boolean
  platePos: PlatePos
}
type GoalData = {
  id: number
  isCompleted: boolean
  actionLabel: string
  title: string
  iconName: string
  iconColor: string
  percentLabel: string
  barPercent: number
  barTone: 'ok' | 'gold'
  amountsLabel: string
  shortfallLabel: string | null
  canMoveUp: boolean
  canMoveDown: boolean
  folderLabel: string
  platePos: PlatePos
  hasBorderBottom: boolean
}
type EmptyPlateData = { text: string }

type Rows = {
  hero: HeroData
  header: HeaderData
  folderHeader: FolderHeaderData
  goal: GoalData
  completedHeader: Record<string, never>
  emptyPlate: EmptyPlateData
}

let onGoalAction: ((id: number, isCompleted: boolean) => void) | null = null
let onGoalMove: ((id: number, direction: -1 | 1) => void) | null = null
let onSectionToggle: ((folder: string) => void) | null = null
let onGoalFolder: ((id: number) => void) | null = null
let onGoalTap: ((id: number) => void) | null = null
let onToggleAllFolders: (() => void) | null = null
let onAddGoal: (() => void) | null = null

function segmentStyle(pos: PlatePos) {
  const gradient = {
    type: 'linear-gradient' as const,
    colors: [palette.plateHi, palette.plate],
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
  }
  const style: {
    background: string | typeof gradient
    cornerRadius?: number
    maskedCorners?: ('topLeft' | 'topRight' | 'bottomLeft' | 'bottomRight')[]
  } = { background: palette.plate }
  if (pos === 'first' || pos === 'single') {
    style.background = gradient
  }
  if (pos === 'first') {
    style.cornerRadius = 20
    style.maskedCorners = ['topLeft', 'topRight']
  } else if (pos === 'last') {
    style.cornerRadius = 20
    style.maskedCorners = ['bottomLeft', 'bottomRight']
  } else if (pos === 'single') {
    style.cornerRadius = 20
  }
  return style
}

function PlateEdges({ pos }: { pos: PlatePos }) {
  return (
    <>
      <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 1 }} style={{ background: palette.hairlineSoft }} />
      <View isUserInteractionEnabled={false} layout={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 1 }} style={{ background: palette.hairlineSoft }} />
      {pos === 'first' || pos === 'single' ? (
        <>
          <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1 }} style={{ background: palette.hairlineSoft }} />
          <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, top: 1, height: 1 }} style={{ background: palette.highlight }} />
        </>
      ) : null}
      {pos === 'last' || pos === 'single' ? (
        <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} style={{ background: palette.hairlineSoft }} />
      ) : null}
    </>
  )
}

const renderers: ListRenderers<Rows> = {
  hero: ({ item }) => {
    const d = item.data
    return (
      <HeroCard>
        <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
          Saved towards goals
        </AppText>
        <View layout={{ marginTop: 4 }}>
          <VerdictFigure amount={d.savedLabel} />
        </View>
        <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
          {d.subLabel}
        </AppText>
        {d.shortfallLabel != null ? (
          <AppText fontSize={13} lineHeight={18} color={palette.ember} layout={{ marginTop: 8 }} numberOfLines={2}>
            {d.shortfallLabel}
          </AppText>
        ) : null}
      </HeroCard>
    )
  },
  header: ({ item }) => {
    const d = item.data
    const toggleTap = new TapGestureRecognizer()
    toggleTap.onTap = () => onToggleAllFolders?.()
    return (
      <View layout={{ paddingTop: 28 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
            Your goals
          </AppText>
          {d.toggleLabel != null ? (
            <View layout={{ minHeight: 44, justifyContent: 'center' }} gestureRecognizers={[toggleTap]}>
              <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
                {d.toggleLabel}
              </AppText>
            </View>
          ) : null}
        </View>
        <AppText fontSize={13} lineHeight={18} color={palette.inkSoft} layout={{ marginTop: 4, marginBottom: 12 }} numberOfLines={3}>
          Progress follows your real account balances. Listed by priority: when an account runs short, goals lower in
          this list lose their backing first.
        </AppText>
      </View>
    )
  },
  folderHeader: ({ item }) => {
    const d = item.data
    const tap = new TapGestureRecognizer()
    tap.onTap = () => onSectionToggle?.(d.folder)
    return (
      <View
        layout={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 18 }}
        style={segmentStyle(d.platePos)}
        gestureRecognizers={d.collapsible ? [tap] : undefined}
      >
        <PlateEdges pos={d.platePos} />
        <AppText fontWeight="semibold" fontSize={16} lineHeight={24} color={palette.inkBright} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {d.folder}
        </AppText>
        {d.countLabel != null ? (
          <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
            {d.countLabel}
          </AppText>
        ) : null}
        {d.collapsible ? (
          <SilverIcon name={d.isCollapsed ? 'chevron-forward' : 'chevron-down'} size={16} color={palette.gold} />
        ) : null}
      </View>
    )
  },
  goal: ({ item }) => {
    const d = item.data
    // Fresh recognizers per cell bind: recycled cells rebind with a new id.
    const tap = new TapGestureRecognizer()
    tap.onTap = () => onGoalTap?.(d.id)
    const actionTap = new TapGestureRecognizer()
    actionTap.onTap = () => onGoalAction?.(d.id, d.isCompleted)
    const upTap = new TapGestureRecognizer()
    upTap.onTap = () => onGoalMove?.(d.id, -1)
    const downTap = new TapGestureRecognizer()
    downTap.onTap = () => onGoalMove?.(d.id, 1)
    const folderTap = new TapGestureRecognizer()
    folderTap.onTap = () => onGoalFolder?.(d.id)
    return (
      <View layout={{ paddingHorizontal: 18, paddingVertical: 14 }} style={segmentStyle(d.platePos)}>
        <PlateEdges pos={d.platePos} />
        {d.hasBorderBottom ? (
          <View isUserInteractionEnabled={false} layout={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 1 }} style={{ background: palette.hairlineSoft }} />
        ) : null}
        <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View
            layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
            style={{ background: palette.ground, cornerRadius: 12 }}
            gestureRecognizers={[tap]}
          >
            <SilverIcon name={d.iconName} size={20} color={d.iconColor} />
          </View>
          <View layout={{ flex: 1 }} gestureRecognizers={[tap]}>
            <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                {d.title}
              </AppText>
              <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                {d.percentLabel}
              </AppText>
            </View>
            <View layout={{ height: 8, marginTop: 8, overflow: 'hidden' }} style={{ background: palette.ground, cornerRadius: 4 }}>
              <EngravedBar widthPercent={d.barPercent} height={8} tone={d.barTone} />
            </View>
            <AppText fontSize={13} lineHeight={18} color={palette.inkSoft} layout={{ marginTop: 6 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {d.amountsLabel}
            </AppText>
            {d.shortfallLabel != null ? (
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
                <SilverIcon name="alert-circle-outline" size={14} color={palette.ember} />
                <AppText fontSize={13} lineHeight={18} color={palette.ember} layout={{ flex: 1 }}>
                  {d.shortfallLabel}
                </AppText>
              </View>
            ) : null}
          </View>
          {/* Round-3 nitro row actions (mobile: inside the goal sheet). */}
          {!d.isCompleted ? (
            <View layout={{ alignItems: 'center', justifyContent: 'center' }}>
              <View layout={{ width: 32, height: 28, alignItems: 'center', justifyContent: 'center' }} gestureRecognizers={d.canMoveUp ? [upTap] : undefined}>
                <SilverIcon name="arrow-up" size={16} color={d.canMoveUp ? palette.verdigrisLt : palette.inkFaint} />
              </View>
              <View layout={{ width: 32, height: 28, alignItems: 'center', justifyContent: 'center' }} gestureRecognizers={d.canMoveDown ? [downTap] : undefined}>
                <SilverIcon name="arrow-down" size={16} color={d.canMoveDown ? palette.verdigrisLt : palette.inkFaint} />
              </View>
            </View>
          ) : null}
          <View layout={{ alignItems: 'center' }}>
            <View
              layout={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderWidth: 1 }}
              style={{ borderColor: palette.verdigrisDeep, cornerRadius: 999 }}
              gestureRecognizers={[actionTap]}
            >
              <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
                {d.actionLabel}
              </AppText>
            </View>
            <View layout={{ minHeight: 28, justifyContent: 'center', paddingHorizontal: 6, marginTop: 2 }} gestureRecognizers={[folderTap]}>
              <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                {d.folderLabel}
              </AppText>
            </View>
          </View>
        </View>
      </View>
    )
  },
  completedHeader: () => (
    <View layout={{ paddingTop: 28, paddingBottom: 12 }}>
      <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
        Completed
      </AppText>
    </View>
  ),
  emptyPlate: ({ item }) => {
    const d = item.data
    return (
      <Plate>
        <View layout={{ alignItems: 'flex-start', gap: 16 }}>
          <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={2}>
            {d.text}
          </AppText>
          <SilverButton label="Add a goal" variant="secondary" onPress={() => onAddGoal?.()} />
        </View>
      </Plate>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      hero: (before, after) =>
        before.data.savedLabel === after.data.savedLabel &&
        before.data.subLabel === after.data.subLabel &&
        before.data.shortfallLabel === after.data.shortfallLabel,
      header: (before, after) => before.data.toggleLabel === after.data.toggleLabel,
      folderHeader: (before, after) =>
        before.data.folder === after.data.folder &&
        before.data.countLabel === after.data.countLabel &&
        before.data.collapsible === after.data.collapsible &&
        before.data.isCollapsed === after.data.isCollapsed &&
        before.data.platePos === after.data.platePos,
      goal: (before, after) =>
        before.data.id === after.data.id &&
        before.data.isCompleted === after.data.isCompleted &&
        before.data.actionLabel === after.data.actionLabel &&
        before.data.title === after.data.title &&
        before.data.iconName === after.data.iconName &&
        before.data.iconColor === after.data.iconColor &&
        before.data.percentLabel === after.data.percentLabel &&
        before.data.barPercent === after.data.barPercent &&
        before.data.barTone === after.data.barTone &&
        before.data.amountsLabel === after.data.amountsLabel &&
        before.data.shortfallLabel === after.data.shortfallLabel &&
        before.data.canMoveUp === after.data.canMoveUp &&
        before.data.canMoveDown === after.data.canMoveDown &&
        before.data.folderLabel === after.data.folderLabel &&
        before.data.platePos === after.data.platePos &&
        before.data.hasBorderBottom === after.data.hasBorderBottom,
      completedHeader: () => true,
      emptyPlate: (before, after) => before.data.text === after.data.text,
    },
  })
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const

/** Mobile shows the target as "Mon YYYY" (en-MY). */
function formatTargetDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

const UNFILED = 'Unfiled'

type FormatRM = (value: number, options?: { decimals?: boolean; alwaysShow?: boolean }) => string

function toGoalData(
  g: GoalWithProgress,
  formatRM: FormatRM,
  platePos: PlatePos,
  hasBorderBottom: boolean,
  canMoveUp: boolean,
  canMoveDown: boolean,
): GoalData {
  const done = g.status === 'COMPLETED'
  const clamped = Math.max(0, Math.min(1, g.progress))
  const percent = Math.round(clamped * 100)
  const sourceCount = g.sources.length
  const dateLabel = g.target_date ? formatTargetDate(String(g.target_date)) : null
  const amountsLabel =
    `${formatRM(g.current)} / ${formatRM(g.target_amount)}` +
    (!done && sourceCount > 0 ? ` · ${sourceCount} ${sourceCount === 1 ? 'source' : 'sources'}` : '') +
    (!done && sourceCount === 0 ? ' · No source yet' : '') +
    (dateLabel ? ` · by ${dateLabel}` : '')

  return {
    id: g.id,
    isCompleted: done,
    actionLabel: done ? 'Reopen' : 'Complete',
    title: g.name,
    iconName: goalGlyph(g.icon),
    iconColor: done ? palette.gold : palette.verdigrisLt,
    percentLabel: done ? 'Done' : `${percent}%`,
    // Mobile's ProgressBar floors a started fill at 8px (~2.5% of a track).
    barPercent: clamped > 0 ? Math.max(clamped * 100, 2.5) : 0,
    barTone: g.reached || done ? 'gold' : 'ok',
    amountsLabel,
    shortfallLabel: g.shortfall > 0 ? `${formatRM(g.shortfall, { decimals: true })} short of what you reserved` : null,
    canMoveUp,
    canMoveDown,
    folderLabel: g.folder?.trim() ? g.folder.trim() : UNFILED,
    platePos,
    hasBorderBottom,
  }
}

type ListItem =
  | { type: 'hero'; key: string; data: HeroData; height: number }
  | { type: 'header'; key: string; data: HeaderData; height: number }
  | { type: 'folderHeader'; key: string; data: FolderHeaderData; height: number }
  | { type: 'goal'; key: string; data: GoalData; height: number }
  | { type: 'completedHeader'; key: string; data: Record<string, never>; height: number }
  | { type: 'emptyPlate'; key: string; data: EmptyPlateData; height: number }

const HERO_BASE_H = 44 + 20 + 4 + 60 + 4 + 20
const HEADER_H_WITH_TOGGLE = 28 + 44 + 4 + 54 + 12
const HEADER_H_NO_TOGGLE = 28 + 24 + 4 + 54 + 12
const FOLDER_HEADER_H = 52
const COMPLETED_HEADER_H = 28 + 24 + 12
const EMPTY_PLATE_H = 32 + 40 + 16 + 48

function goalRowHeight(d: GoalData): number {
  const textColH = 60 + (d.shortfallLabel != null ? 22 : 0)
  const additionsH = Math.max(d.isCompleted ? 0 : 56, 44 + 2 + 28)
  return 28 + Math.max(textColH, additionsH)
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
    .map(([folder, groupGoals]) => ({ folder, goals: groupGoals }))
    .sort((a, b) => a.folder.localeCompare(b.folder))
  return { groups, ungrouped }
}

function toListItems(
  goals: GoalWithProgress[],
  formatRM: FormatRM,
  collapsedFolders: ReadonlySet<string>,
): ListItem[] {
  const active = goals.filter((g) => g.status === 'ACTIVE')
  const completed = goals.filter((g) => g.status === 'COMPLETED')
  const { groups, ungrouped } = groupByFolder(active)
  const saved = active.reduce((s, g) => s + g.current, 0)
  const target = active.reduce((s, g) => s + g.target_amount, 0)
  const shortfall = active.reduce((s, g) => s + g.shortfall, 0)

  const items: ListItem[] = [
    {
      type: 'hero',
      key: 'hero',
      data: {
        savedLabel: formatRM(saved),
        subLabel:
          active.length === 0
            ? 'No active goals yet.'
            : `of ${formatRM(target)} · ${active.length} active ${active.length === 1 ? 'goal' : 'goals'}`,
        shortfallLabel: shortfall > 0 ? `${formatRM(shortfall, { decimals: true })} you reserved isn't in your accounts anymore.` : null,
      },
      height: HERO_BASE_H + (shortfall > 0 ? 8 + 36 : 0),
    },
    {
      type: 'header',
      key: 'header',
      data: {
        toggleLabel: groups.length > 0 ? (groups.every((g) => collapsedFolders.has(g.folder)) ? 'Expand all' : 'Collapse all') : null,
      },
      height: groups.length > 0 ? HEADER_H_WITH_TOGGLE : HEADER_H_NO_TOGGLE,
    },
  ]

  const activeIndexOf = (g: GoalWithProgress) => active.indexOf(g)
  const pushPlate = (
    header: FolderHeaderData | null,
    rows: GoalWithProgress[],
  ) => {
    const posFor = (index: number, total: number): PlatePos =>
      total === 1 ? 'single' : index === 0 ? 'first' : index === total - 1 ? 'last' : 'middle'
    const total = header && header.isCollapsed ? 1 : (header ? 1 : 0) + rows.length
    let segment = 0
    if (header) {
      items.push({ type: 'folderHeader', key: `folder-${header.folder}-${header.collapsible ? 'named' : 'unfiled'}`, data: { ...header, platePos: posFor(segment, total) }, height: FOLDER_HEADER_H })
      segment++
      if (header.isCollapsed) return
    }
    rows.forEach((g, i) => {
      const gi = activeIndexOf(g)
      const data = toGoalData(
        g,
        formatRM,
        posFor(segment, total),
        i < rows.length - 1,
        !g.status.includes('COMPLETED') && gi > 0,
        gi >= 0 && gi < active.length - 1,
      )
      items.push({ type: 'goal', key: String(g.id), data, height: goalRowHeight(data) })
      segment++
    })
  }

  if (active.length === 0) {
    items.push({
      type: 'emptyPlate',
      key: 'empty-active',
      data: { text: 'Set a target, then reserve money for it from one or more of your accounts.' },
      height: EMPTY_PLATE_H,
    })
  } else {
    for (const group of groups) {
      const isCollapsed = collapsedFolders.has(group.folder)
      pushPlate(
        { folder: group.folder, countLabel: countLabel(group.goals.length), collapsible: true, isCollapsed, platePos: 'single' },
        group.goals,
      )
    }
    if (ungrouped.length > 0) {
      pushPlate(
        groups.length > 0
          ? { folder: UNFILED, countLabel: null, collapsible: false, isCollapsed: false, platePos: 'single' }
          : null,
        ungrouped,
      )
    }
  }

  if (completed.length > 0) {
    items.push({ type: 'completedHeader', key: 'completed-header', data: {}, height: COMPLETED_HEADER_H })
    const total = completed.length
    completed.forEach((g, i) => {
      const platePos: PlatePos = total === 1 ? 'single' : i === 0 ? 'first' : i === total - 1 ? 'last' : 'middle'
      const data = toGoalData(g, formatRM, platePos, i < total - 1, false, false)
      items.push({ type: 'goal', key: String(g.id), data, height: goalRowHeight(data) })
    })
  }

  return items
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number }

export function GoalsScreen() {
  const { formatRM, hideAmounts, setHideAmounts } = useFormatRM()
  const queryClient = useQueryClient()
  const goalsQuery = useGetGoals()
  const goals = goalsQuery.data ?? null
  const { mutateAsync: completeGoal } = useCompleteGoal()
  const { mutateAsync: reopenGoal } = useReopenGoal()
  const { mutateAsync: moveGoal } = useMoveGoal()
  const { mutateAsync: moveGoalToFolder } = useMoveGoalToFolder()
  const state: LoadState = goalsQuery.isError
    ? { status: 'error', message: goalsQuery.error instanceof Error ? goalsQuery.error.message : String(goalsQuery.error) }
    : goalsQuery.isPending || !goals
      ? { status: 'loading' }
      : { status: 'ready', count: goals.length }
  const [dataSource] = useState(createDataSource)
  const [showGoalSheet, setShowGoalSheet] = useState(false)
  const [editingGoal, setEditingGoal] = useState<GoalWithProgress | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(new Set())
  const [refreshing, setRefreshing] = useState(false)
  const [pickerGoalId, setPickerGoalId] = useState<number | null>(null)
  const [pickerGoalName, setPickerGoalName] = useState('')
  const [pickerFolders, setPickerFolders] = useState<(string | null)[]>([])
  const [pickerCurrentFolder, setPickerCurrentFolder] = useState<string | null>(null)
  const [pickerBusy, setPickerBusy] = useState(false)
  const goalsRef = useRef<GoalWithProgress[]>([])
  const actingRef = useRef(false)

  const openAdd = () => {
    setEditingGoal(null)
    setShowGoalSheet(true)
  }

  onAddGoal = openAdd

  onGoalTap = (id) => {
    const goal = goalsRef.current.find((g) => g.id === id)
    if (!goal) return
    setEditingGoal(goal)
    setShowGoalSheet(true)
  }

  onGoalAction = (id, isCompleted) => {
    if (actingRef.current) return
    actingRef.current = true
    setActionError(null)
    ;(async () => {
      try {
        if (isCompleted) await reopenGoal(id)
        else await completeGoal(id)
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        actingRef.current = false
      }
    })()
  }

  onGoalMove = (id, direction) => {
    if (actingRef.current) return
    actingRef.current = true
    setActionError(null)
    ;(async () => {
      try {
        await moveGoal({ id, direction })
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        actingRef.current = false
      }
    })()
  }

  onGoalFolder = (id) => {
    const goal = goalsRef.current.find((g) => g.id === id)
    if (!goal) return
    const folders = [...new Set(goalsRef.current.map((g) => g.folder?.trim()).filter((f): f is string => !!f))].sort((a, b) =>
      a.localeCompare(b),
    )
    setPickerGoalId(id)
    setPickerGoalName(goal.name)
    setPickerCurrentFolder(goal.folder?.trim() || null)
    setPickerFolders([null, ...folders])
  }

  function handleSelectFolder(folder: string | null) {
    if (pickerGoalId == null || actingRef.current) return
    if (folder === pickerCurrentFolder) {
      setPickerGoalId(null)
      return
    }
    actingRef.current = true
    setPickerBusy(true)
    setActionError(null)
    const goalId = pickerGoalId
    ;(async () => {
      try {
        await moveGoalToFolder({ id: goalId, folder })
        setPickerGoalId(null)
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        actingRef.current = false
        setPickerBusy(false)
      }
    })()
  }

  onSectionToggle = (folder) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      return next
    })
  }

  onToggleAllFolders = () => {
    const { groups } = groupByFolder(goalsRef.current.filter((g) => g.status === 'ACTIVE'))
    if (groups.length === 0) return
    const allCollapsed = groups.every((g) => collapsedFolders.has(g.folder))
    setCollapsedFolders(allCollapsed ? new Set() : new Set(groups.map((g) => g.folder)))
  }

  useEffect(() => {
    if (!goals) return
    goalsRef.current = goals
    dataSource.replaceData(toListItems(goals, formatRM, collapsedFolders))
    // formatRM reads hideAmounts from the hook; a flip rebuilds the labels.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataSource, goals, collapsedFolders, hideAmounts])

  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: ['goals'] })
  }
  const retry = () => {
    void queryClient.resetQueries({ queryKey: ['goals'] })
  }

  return (
    <ScreenFrame
      title="My savings"
      onBack={goBack}
      dock={false}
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
      {pickerGoalId != null ? (
        <View layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8 }}>
          <Plate>
            <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkBright} layout={{ marginBottom: 8 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {`Move ${pickerGoalName} to folder`}
            </AppText>
            {pickerFolders.map((folder) => (
              <View key={folder ?? '__none__'} layout={{ marginBottom: 6 }}>
                <SilverButton
                  label={`${folder ?? 'No folder'}${folder === pickerCurrentFolder ? ' (current)' : ''}`}
                  variant="secondary"
                  full
                  disabled={pickerBusy}
                  onPress={() => handleSelectFolder(folder)}
                />
              </View>
            ))}
            <SilverButton label="Cancel" variant="text" disabled={pickerBusy} onPress={() => setPickerGoalId(null)} />
          </Plate>
        </View>
      ) : null}

      {actionError != null ? (
        <View layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8 }}>
          <AppText fontSize={13} lineHeight={18} color={palette.ember} numberOfLines={2}>
            {actionError}
          </AppText>
        </View>
      ) : null}

      {state.status === 'loading' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <LoadingRows count={3} />
          </ScrollViewContent>
        </ScrollView>
      ) : state.status === 'error' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <ErrorState message={state.message} onRetry={retry} />
          </ScrollViewContent>
        </ScrollView>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={110}
          contentPadding={{ top: 8, right: CONTENT_INSET, bottom: 40, left: CONTENT_INSET }}
          refreshControl={{
            onRefresh: () => {
              setRefreshing(true)
              void goalsQuery.refetch().finally(() => setRefreshing(false))
            },
            refreshing,
          }}
          layout={{ flex: 1 }}
        />
      )}

      <GoalSheet
        visible={showGoalSheet}
        goal={editingGoal}
        onClose={() => setShowGoalSheet(false)}
        onSaved={reload}
      />
    </ScreenFrame>
  )
}
