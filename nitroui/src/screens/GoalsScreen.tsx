import { useEffect, useRef, useState } from 'react'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay } from '../theme/fonts'
import { GoalSheet } from '../components/goals/goal-sheet'
import { IconButton } from '../components/silver/icon-button'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { palette } from '../constants/palette'
import type { GoalWithProgress } from '../interface/goal'
import { completeGoal, getGoals, moveGoal, moveGoalToFolder, reopenGoal } from '../local/goal-service'
import { round2 } from '../local/money'

// Real Goals screen (read-only pilot): saved-now header + goal rows grouped
// by folder, via getGoals() (active by priority, then completed).
// Rendering follows TransactionsScreen/HomeScreen: `List` (native recycled
// cells via ListDataSource) because goals are an unbounded collection and
// each row carries a progress bar — ScrollView would keep every row in the
// tree (docs/components/list.md vs scroll-view.md). The renderers below are
// module-scope: they read the live `palette` object when a cell binds.
// Grouping mirrors mobile/components/goals: active goals grouped by their
// freeform folder (headers shown only when a named folder exists, "Unfiled"
// otherwise), completed goals under their own section at the end.
// The source icon is an Ionicons glyph name; SilverIcon currently maps only
// a few glyphs and placeholders the rest (no icon font in the renderer).
// The header "+" opens GoalSheet (create; its edit mode carries delete).
// Each row carries a Complete/Reopen pill (completeGoal/reopenGoal, then a
// list reload); the tap handler is a module variable the component
// re-points each render — the TransactionsScreen pattern.
// Priority ↑/↓ (moveGoal) sits beside the pill. Priority is GLOBAL over
// all active goals (mobile goal-sheet semantics: the server swaps with
// the neighbouring active goal whatever folder it is in), so the arrows
// disable only at the ends of the whole active list, not of the folder
// group. The small folder label under the pill opens a picker listing
// every folder in use plus "No folder" (moveGoalToFolder); named folder
// headers collapse/expand locally (mobile: only named folders collapse —
// Unfiled/Completed stay open). Pull-to-refresh uses List refreshControl.
// TODO(real port): hide-amounts privacy toggle, and remount/rebind on
// theme change.

type GoalRowData = {
  id: number
  isCompleted: boolean
  actionLabel: string
  title: string
  iconName: string
  percentLabel: string
  /** 0..100, drives the progress-bar fill width (percent string). */
  progressPct: number
  barColor: string
  amountsLabel: string
  metaLabel: string
  shortfallLabel: string | null
  canMoveUp: boolean
  canMoveDown: boolean
  /** Current folder (or "Unfiled"); tapping it opens the folder picker. */
  folderLabel: string
}

type SectionRowData = {
  title: string
  countLabel: string
  /** Named folders only (mobile semantics); Unfiled/Completed never collapse. */
  collapsible: boolean
  isCollapsed: boolean
}

type Rows = { section: SectionRowData; goal: GoalRowData }

/** Re-pointed by GoalsScreen each render; row pills call it per cell bind. */
let onGoalAction: ((id: number, isCompleted: boolean) => void) | null = null
/** Re-pointed by GoalsScreen each render; ↑/↓ controls call it per cell bind. */
let onGoalMove: ((id: number, direction: -1 | 1) => void) | null = null
/** Re-pointed by GoalsScreen each render; folder headers call it per cell bind. */
let onSectionToggle: ((folder: string) => void) | null = null
/** Re-pointed by GoalsScreen each render; per-row folder labels call it per cell bind. */
let onGoalFolder: ((id: number) => void) | null = null

const renderers: ListRenderers<Rows> = {
  section: ({ item }) => {
    const d = item.data
    // Fresh recognizer per cell bind; only named-folder headers toggle.
    const sectionTap = new TapGestureRecognizer()
    sectionTap.onTap = () => onSectionToggle?.(d.title)
    return (
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2, paddingTop: 14, paddingBottom: 6 }}
        gestureRecognizers={d.collapsible ? [sectionTap] : undefined}
      >
        <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
          {d.title}
        </Text>
        <Text color={palette.inkFaint} fontSize={12} layout={{ marginLeft: 8 }} numberOfLines={1} iosRenderer="core-text">
          {d.countLabel}
        </Text>
        <View layout={{ flex: 1 }} />
        {d.collapsible ? (
          <SilverIcon name={d.isCollapsed ? 'chevron-forward' : 'chevron-down'} size={16} color={palette.gold} />
        ) : null}
      </View>
    )
  },
  goal: ({ item }) => {
    const d = item.data
    // Fresh recognizer per cell bind: recycled cells rebind with a new id.
    const actionTap = new TapGestureRecognizer()
    actionTap.onTap = () => onGoalAction?.(d.id, d.isCompleted)
    const upTap = new TapGestureRecognizer()
    upTap.onTap = () => onGoalMove?.(d.id, -1)
    const downTap = new TapGestureRecognizer()
    downTap.onTap = () => onGoalMove?.(d.id, 1)
    const folderTap = new TapGestureRecognizer()
    folderTap.onTap = () => onGoalFolder?.(d.id)
    return (
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <View
          layout={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginRight: 12 }}
          style={{ background: palette.ground, cornerRadius: 12 }}
        >
          <SilverIcon name={d.iconName} size={20} color={palette.verdigrisLt} />
        </View>
        <View layout={{ flex: 1 }}>
          <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {d.title}
            </Text>
            <Text color={palette.inkBright} fontSize={14} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
              {d.percentLabel}
            </Text>
          </View>
          <View
            layout={{ height: 8, marginTop: 8, overflow: 'hidden' }}
            style={{ background: palette.ground, cornerRadius: 4 }}
          >
            {d.progressPct > 0 ? (
              <View layout={{ width: `${d.progressPct}%`, height: 8 }} style={{ background: d.barColor, cornerRadius: 4 }} />
            ) : null}
          </View>
          <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 6 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.amountsLabel}
          </Text>
          <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.metaLabel}
          </Text>
          {d.shortfallLabel != null ? (
            <Text color={palette.ember} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {d.shortfallLabel}
            </Text>
          ) : null}
        </View>
        {!d.isCompleted ? (
          <View layout={{ alignItems: 'center', justifyContent: 'center', marginLeft: 10 }}>
            <View
              layout={{ width: 32, height: 28, alignItems: 'center', justifyContent: 'center' }}
              gestureRecognizers={d.canMoveUp ? [upTap] : undefined}
            >
              <SilverIcon name="arrow-up" size={16} color={d.canMoveUp ? palette.verdigrisLt : palette.inkFaint} />
            </View>
            <View
              layout={{ width: 32, height: 28, alignItems: 'center', justifyContent: 'center' }}
              gestureRecognizers={d.canMoveDown ? [downTap] : undefined}
            >
              <SilverIcon name="arrow-down" size={16} color={d.canMoveDown ? palette.verdigrisLt : palette.inkFaint} />
            </View>
          </View>
        ) : null}
        <View layout={{ marginLeft: 10, alignItems: 'center' }}>
          <View
            layout={{ minHeight: 36, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1 }}
            style={{ borderColor: palette.verdigrisDeep, cornerRadius: 18 }}
            gestureRecognizers={[actionTap]}
          >
            <Text color={palette.verdigrisLt} fontSize={12} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">
              {d.actionLabel}
            </Text>
          </View>
          <View
            layout={{ minHeight: 28, justifyContent: 'center', paddingHorizontal: 6, marginTop: 2 }}
            gestureRecognizers={[folderTap]}
          >
            <Text color={palette.inkFaint} fontSize={11} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {d.folderLabel}
            </Text>
          </View>
        </View>
      </View>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      section: (before, after) =>
        before.data.title === after.data.title &&
        before.data.countLabel === after.data.countLabel &&
        before.data.collapsible === after.data.collapsible &&
        before.data.isCollapsed === after.data.isCollapsed,
      goal: (before, after) =>
        before.data.id === after.data.id &&
        before.data.isCompleted === after.data.isCompleted &&
        before.data.actionLabel === after.data.actionLabel &&
        before.data.title === after.data.title &&
        before.data.iconName === after.data.iconName &&
        before.data.percentLabel === after.data.percentLabel &&
        before.data.progressPct === after.data.progressPct &&
        before.data.barColor === after.data.barColor &&
        before.data.amountsLabel === after.data.amountsLabel &&
        before.data.metaLabel === after.data.metaLabel &&
        before.data.shortfallLabel === after.data.shortfallLabel &&
        before.data.canMoveUp === after.data.canMoveUp &&
        before.data.canMoveDown === after.data.canMoveDown &&
        before.data.folderLabel === after.data.folderLabel,
    },
  })
}

const rmFormatter: Intl.NumberFormat | null = (() => {
  try {
    return new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  } catch {
    return null
  }
})()

function groupSelected(value: number): string {
  const [whole, fraction] = value.toFixed(2).split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return fraction != null ? `${grouped}.${fraction}` : grouped
}

function formatRM(value: number): string {
  const rounded = round2(Math.abs(value))
  const body = rmFormatter ? rmFormatter.format(rounded) : groupSelected(rounded)
  return `RM ${body}`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Mobile shows the target as "Mon YYYY" (en-MY). */
function formatTargetDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10)
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

const UNFILED = 'Unfiled'

function folderOf(g: GoalWithProgress): string {
  return g.folder?.trim() ? g.folder.trim() : UNFILED
}

function toRow(g: GoalWithProgress, canMoveUp = false, canMoveDown = false): GoalRowData {
  const done = g.status === 'COMPLETED'
  const percent = Math.round(Math.max(0, Math.min(1, g.progress)) * 100)
  const metaParts: string[] = [done ? 'Completed' : g.reached ? 'Target reached' : 'Active']
  if (g.target_date) metaParts.push(`by ${formatTargetDate(g.target_date)}`)
  if (!done) {
    metaParts.push(
      g.sources.length > 0
        ? `${g.sources.length} ${g.sources.length === 1 ? 'source' : 'sources'}`
        : 'No source yet',
    )
  }
  return {
    id: g.id,
    isCompleted: done,
    actionLabel: done ? 'Reopen' : 'Complete',
    // Fallback glyph mirrors mobile goal-icons GOAL_ICONS[0].
    title: g.name,
    iconName: g.icon?.trim() ? g.icon.trim() : 'wallet-outline',
    percentLabel: done ? 'Done' : `${percent}%`,
    progressPct: percent,
    barColor: done || g.reached ? palette.gold : palette.verdigrisLt,
    amountsLabel: `${formatRM(g.current)} / ${formatRM(g.target_amount)}`,
    metaLabel: metaParts.join(' · '),
    shortfallLabel: !done && round2(g.shortfall) > 0 ? `${formatRM(g.shortfall)} short of what you reserved` : null,
    canMoveUp,
    canMoveDown,
    folderLabel: folderOf(g),
  }
}

type ListItem =
  | { type: 'section'; key: string; data: SectionRowData; height: number }
  | { type: 'goal'; key: string; data: GoalRowData; height: number }

const GOAL_ROW_HEIGHT = 108
const GOAL_ROW_HEIGHT_WITH_SHORTFALL = 128
const SECTION_ROW_HEIGHT = 44

function countLabel(n: number): string {
  return `${n} ${n === 1 ? 'goal' : 'goals'}`
}

function toListItems(goals: GoalWithProgress[], collapsedFolders: ReadonlySet<string> = new Set()): ListItem[] {
  const active = goals.filter((g) => g.status === 'ACTIVE')
  const completed = goals.filter((g) => g.status === 'COMPLETED')
  const showFolderHeaders = active.some((g) => folderOf(g) !== UNFILED)

  // Groups in first-appearance order, service order preserved within each.
  const groups = new Map<string, GoalWithProgress[]>()
  for (const g of active) {
    const folder = folderOf(g)
    const group = groups.get(folder)
    if (group) group.push(g)
    else groups.set(folder, [g])
  }

  const items: ListItem[] = []
  const pushGoal = (g: GoalWithProgress, canMoveUp = false, canMoveDown = false) => {
    const data = toRow(g, canMoveUp, canMoveDown)
    items.push({
      type: 'goal',
      key: String(g.id),
      data,
      height: data.shortfallLabel != null ? GOAL_ROW_HEIGHT_WITH_SHORTFALL : GOAL_ROW_HEIGHT,
    })
  }

  for (const [folder, groupGoals] of groups) {
    // Mobile: only named folders collapse; "Unfiled" is a plain header.
    const collapsible = folder !== UNFILED
    const isCollapsed = collapsible && collapsedFolders.has(folder)
    if (showFolderHeaders) {
      items.push({
        type: 'section',
        key: `folder-${folder}`,
        data: { title: folder, countLabel: countLabel(groupGoals.length), collapsible, isCollapsed },
        height: SECTION_ROW_HEIGHT,
      })
    }
    if (isCollapsed) continue
    // Move edges are the ends of the GLOBAL active list (service order),
    // not of this folder group: moveGoal swaps priority with the
    // neighbouring active goal even when it sits in another folder.
    groupGoals.forEach((g) => {
      const globalIndex = active.indexOf(g)
      pushGoal(g, globalIndex > 0, globalIndex >= 0 && globalIndex < active.length - 1)
    })
  }

  if (completed.length > 0) {
    items.push({
      type: 'section',
      key: 'completed',
      data: { title: 'Completed', countLabel: countLabel(completed.length), collapsible: false, isCollapsed: false },
      height: SECTION_ROW_HEIGHT,
    })
    completed.forEach((g) => pushGoal(g))
  }

  return items
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number; savedLabel: string; subLabel: string; shortfallLabel: string | null }

export function GoalsScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [showGoalSheet, setShowGoalSheet] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [actionError, setActionError] = useState<string | null>(null)
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(new Set())
  const [refreshing, setRefreshing] = useState(false)
  // Folder picker (opened from a row's folder label): goal + its current
  // folder, plus every folder in use (null first = "No folder").
  const [pickerGoalId, setPickerGoalId] = useState<number | null>(null)
  const [pickerGoalName, setPickerGoalName] = useState('')
  const [pickerFolders, setPickerFolders] = useState<(string | null)[]>([])
  const [pickerCurrentFolder, setPickerCurrentFolder] = useState<string | null>(null)
  const [pickerBusy, setPickerBusy] = useState(false)
  const goalsRef = useRef<GoalWithProgress[]>([])
  const actingRef = useRef(false)

  // Row pills (module-scope renderers) call back through this module variable.
  onGoalAction = (id, isCompleted) => {
    if (actingRef.current) return
    actingRef.current = true
    setActionError(null)
    ;(async () => {
      try {
        if (isCompleted) await reopenGoal(id)
        else await completeGoal(id)
        setReloadKey((k) => k + 1)
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        actingRef.current = false
      }
    })()
  }

  // ↑/↓ pills (module-scope renderers) call back through this module variable.
  onGoalMove = (id, direction) => {
    if (actingRef.current) return
    actingRef.current = true
    setActionError(null)
    ;(async () => {
      try {
        await moveGoal(id, direction)
        setReloadKey((k) => k + 1)
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        actingRef.current = false
      }
    })()
  }

  // Per-row folder labels (module-scope renderers) open the folder picker
  // for that goal, listing every folder in use plus "No folder".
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
        await moveGoalToFolder(goalId, folder)
        setPickerGoalId(null)
        setReloadKey((k) => k + 1)
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
      } finally {
        actingRef.current = false
        setPickerBusy(false)
      }
    })()
  }

  // Folder headers (module-scope renderers) toggle local collapse state.
  onSectionToggle = (folder) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev)
      if (next.has(folder)) next.delete(folder)
      else next.add(folder)
      return next
    })
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        // getGoals(): every goal with computed progress (current = backed
        // amount, progress 0..1), active by priority then completed.
        const goals = await getGoals()
        if (cancelled) return
        goalsRef.current = goals
        const active = goals.filter((g) => g.status === 'ACTIVE')
        const completedCount = goals.length - active.length
        const saved = round2(active.reduce((sum, g) => sum + g.current, 0))
        const target = round2(active.reduce((sum, g) => sum + g.target_amount, 0))
        const shortfall = round2(active.reduce((sum, g) => sum + g.shortfall, 0))
        dataSource.replaceData(toListItems(goals, collapsedFolders))
        setState({
          status: 'ready',
          count: goals.length,
          savedLabel: formatRM(saved),
          subLabel:
            active.length > 0
              ? `of ${formatRM(target)} · ${active.length} active ${active.length === 1 ? 'goal' : 'goals'}${
                  completedCount > 0 ? ` · ${completedCount} completed` : ''
                }`
              : `${completedCount} completed ${completedCount === 1 ? 'goal' : 'goals'}`,
          shortfallLabel: shortfall > 0 ? `${formatRM(shortfall)} reserved isn't in your accounts anymore.` : null,
        })
        setRefreshing(false)
      } catch (err) {
        if (!cancelled) {
          setRefreshing(false)
          setState({
            status: 'error',
            message: err instanceof Error ? err.message : String(err),
          })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [dataSource, reloadKey, collapsedFolders])

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text color={palette.inkBright} font={fontDisplay} fontSize={26} layout={{ flex: 1 }} numberOfLines={1} iosRenderer="core-text">
            Goals
          </Text>
          <IconButton icon="add" label="Add goal" onPress={() => setShowGoalSheet(true)} />
        </View>
        {state.status === 'ready' ? (
          <View layout={{ marginTop: 8 }}>
            <Text color={palette.inkSoft} fontSize={13} numberOfLines={1} iosRenderer="core-text">
              {'Saved towards goals'}
            </Text>
            <Text color={palette.inkBright} font={fontDisplay} fontSize={26} layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {state.savedLabel}
            </Text>
            <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {state.subLabel}
            </Text>
            {state.shortfallLabel != null ? (
              <Text color={palette.ember} fontSize={13} layout={{ marginTop: 6 }} numberOfLines={2}>
                {state.shortfallLabel}
              </Text>
            ) : null}
            {actionError != null ? (
              <Text color={palette.ember} fontSize={13} layout={{ marginTop: 6 }} numberOfLines={2}>
                {actionError}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>

      {pickerGoalId != null ? (
        <View layout={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <View layout={{ padding: 12 }} style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}>
            <Text color={palette.inkBright} fontSize={14} fontWeight="semibold" layout={{ marginBottom: 8 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {`Move ${pickerGoalName} to folder`}
            </Text>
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
          </View>
        </View>
      ) : null}

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading goals…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load goals</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.count === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No goals yet</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={2}>Set a target, then reserve money for it from one or more of your accounts.</Text>
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={GOAL_ROW_HEIGHT}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
          refreshControl={{
            onRefresh: () => {
              setRefreshing(true)
              setReloadKey((k) => k + 1)
            },
            refreshing,
          }}
          layout={{ flex: 1 }}
        />
      )}

      <GoalSheet
        visible={showGoalSheet}
        onClose={() => setShowGoalSheet(false)}
        onSaved={() => setReloadKey((k) => k + 1)}
      />
    </View>
  )
}
