import { useEffect, useRef, useState } from 'react'
import { List, ListDataSource, ScrollView, ScrollViewContent, TapGestureRecognizer, View, type ListRenderers } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { ErrorState, LoadingRows } from '../components/silver/screen-state'
import { HeroCard } from '../components/silver/hero-card'
import { PageAddButton } from '../components/silver/page-add'
import { Plate } from '../components/silver/plate'
import { ScreenFrame } from '../components/silver/screen-frame'
import { Seal } from '../components/silver/seal'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { ReminderSheet } from '../components/reminders/reminder-sheet'
import { NotificationTimingCard } from '../components/reminders/notification-timing-card'
import { CONTENT_INSET, palette } from '../constants/palette'
import { formatFriendlyDate } from '../constants/format'
import { goBack } from '../hooks/use-destination-nav'
import type { ReminderInterface } from '../interface/reminder'
import { computeNextDueDate } from '../local/reminder-recurrence'
import { deleteReminder, getAllReminders, pauseReminder, updateReminder } from '../local/reminder-service'
import { syncReminderNotifications } from '../services/reminder-notifications'

// Pixel-exact port of mobile/components/reminders/index.tsx: HeroCard naming
// the next reminder due (22/28 semibold, not a verdict figure), the shared
// NotificationTimingCard, "Your reminders" with Upcoming / Due Today
// segmented tabs (selected = verdigris-deep fill + verdigris-lt border), and
// reminder rows in one plate with the gold-pencil Edit / ember Delete footer.
// Divergences (nitro additions kept): the Mark paid and Pause/Resume footer
// actions (mobile has neither), screen-state loading/error plates, and the
// List container (PTR via its native refreshControl; mobile scrolls).
// The timing cell carries no explicit height: the shared card expands in
// place while editing, so the cell sizes to its content.

type Tab = 'upcoming' | 'due_today'
type PlatePos = 'first' | 'middle' | 'last' | 'single'

const RECURRENCE_LABELS: Record<ReminderInterface['recurrence'], string> = {
  one_time: 'One-time',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Annually',
  custom: 'Custom',
}

type HeroData = { name: string | null; sealLabel: string | null; subLabel: string }
type TabsData = {
  upcomingLabel: string
  dueTodayLabel: string
  upcomingSelected: boolean
  dueTodaySelected: boolean
}
type ReminderData = {
  id: number
  name: string
  metaLabel: string
  noteLabel: string | null
  noteLines: number
  badgeLabel: string
  badgeIsSeal: boolean
  paused: boolean
  markPaid: boolean
  pauseLabel: string | null
  actionDisabled: boolean
  rowPadTop: number
  rowPadBottom: number
  platePos: PlatePos
  hasBorderBottom: boolean
}
type EmptyTabData = { text: string; lines: number }

type Rows = {
  hero: HeroData
  timing: Record<string, never>
  sectionHeader: Record<string, never>
  tabs: TabsData
  reminder: ReminderData
  emptyTab: EmptyTabData
}

let onTogglePause: ((id: number) => void) | null = null
let onMarkPaid: ((id: number) => void) | null = null
let onReminderTap: ((id: number) => void) | null = null
let onDeleteRequest: ((id: number) => void) | null = null
let onTabSelect: ((tab: Tab) => void) | null = null
let onAddReminder: (() => void) | null = null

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
          Next due
        </AppText>
        {d.name != null ? (
          <View layout={{ marginTop: 8, gap: 12 }}>
            <AppText fontWeight="semibold" fontSize={22} lineHeight={28} color={palette.inkBright} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {d.name}
            </AppText>
            {d.sealLabel != null ? <Seal label={d.sealLabel} /> : null}
            <AppText fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
              {d.subLabel}
            </AppText>
          </View>
        ) : (
          <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 8 }} numberOfLines={1} iosRenderer="core-text">
            Nothing is scheduled.
          </AppText>
        )}
      </HeroCard>
    )
  },
  timing: () => (
    <View layout={{ marginTop: 16 }}>
      <NotificationTimingCard />
    </View>
  ),
  sectionHeader: () => (
    <View layout={{ paddingTop: 28 }}>
      <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
        Your reminders
      </AppText>
    </View>
  ),
  tabs: ({ item }) => {
    const d = item.data
    const upcomingTap = new TapGestureRecognizer()
    upcomingTap.onTap = () => onTabSelect?.('upcoming')
    const dueTap = new TapGestureRecognizer()
    dueTap.onTap = () => onTabSelect?.('due_today')
    return (
      <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 12, paddingBottom: 12 }}>
        <View
          layout={{ minHeight: 44, justifyContent: 'center', borderWidth: 1, paddingHorizontal: 16 }}
          style={{
            borderColor: d.upcomingSelected ? palette.verdigrisLt : palette.inkSoft,
            background: d.upcomingSelected ? palette.verdigrisDeep : 'transparent',
            cornerRadius: 999,
          }}
          gestureRecognizers={[upcomingTap]}
        >
          <AppText fontWeight={d.upcomingSelected ? 'semibold' : 'regular'} fontSize={14} lineHeight={20} color={d.upcomingSelected ? palette.inkBright : palette.ink} numberOfLines={1} iosRenderer="core-text">
            {d.upcomingLabel}
          </AppText>
        </View>
        <View
          layout={{ minHeight: 44, justifyContent: 'center', borderWidth: 1, paddingHorizontal: 16 }}
          style={{
            borderColor: d.dueTodaySelected ? palette.verdigrisLt : palette.inkSoft,
            background: d.dueTodaySelected ? palette.verdigrisDeep : 'transparent',
            cornerRadius: 999,
          }}
          gestureRecognizers={[dueTap]}
        >
          <AppText fontWeight={d.dueTodaySelected ? 'semibold' : 'regular'} fontSize={14} lineHeight={20} color={d.dueTodaySelected ? palette.inkBright : palette.ink} numberOfLines={1} iosRenderer="core-text">
            {d.dueTodayLabel}
          </AppText>
        </View>
      </View>
    )
  },
  reminder: ({ item }) => {
    const d = item.data
    const tap = new TapGestureRecognizer()
    tap.onTap = () => onReminderTap?.(d.id)
    const deleteTap = new TapGestureRecognizer()
    deleteTap.onTap = () => {
      if (!d.actionDisabled) onDeleteRequest?.(d.id)
    }
    const markPaidTap = new TapGestureRecognizer()
    markPaidTap.onTap = () => {
      if (!d.actionDisabled) onMarkPaid?.(d.id)
    }
    const pauseTap = new TapGestureRecognizer()
    pauseTap.onTap = () => {
      if (!d.actionDisabled) onTogglePause?.(d.id)
    }
    return (
      <View
        layout={{
          paddingHorizontal: 18,
          paddingTop: (d.platePos === 'first' || d.platePos === 'single' ? 16 : 0) + d.rowPadTop,
          paddingBottom: (d.platePos === 'last' || d.platePos === 'single' ? 16 : 0) + d.rowPadBottom,
        }}
        style={{ ...segmentStyle(d.platePos), opacity: d.paused ? 0.6 : 1 }}
      >
        <PlateEdges pos={d.platePos} />
        <View gestureRecognizers={[tap]}>
          <View layout={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
            <AppText fontWeight="semibold" fontSize={15} lineHeight={20} color={palette.ink} layout={{ flex: 1 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
              {d.name}
            </AppText>
            {d.badgeIsSeal ? (
              <Seal label={d.badgeLabel} />
            ) : (
              <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                {d.badgeLabel}
              </AppText>
            )}
          </View>
          <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 4 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.metaLabel}
          </AppText>
          {d.noteLabel != null ? (
            <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 4 }} numberOfLines={2}>
              {d.noteLabel}
            </AppText>
          ) : null}
        </View>
        <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 24, marginTop: 4 }}>
          <View layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }} gestureRecognizers={[tap]}>
            <SilverIcon name="pencil-outline" size={16} color={palette.gold} />
            <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
              Edit
            </AppText>
          </View>
          <View layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }} gestureRecognizers={[deleteTap]} style={{ opacity: d.actionDisabled ? 0.4 : 1 }}>
            <SilverIcon name="trash-outline" size={16} color={palette.ember} />
            <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ember} numberOfLines={1} iosRenderer="core-text">
              Delete
            </AppText>
          </View>
          {/* Round-3 nitro actions (mobile rows have no equivalent). */}
          {d.markPaid ? (
            <View layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }} gestureRecognizers={[markPaidTap]} style={{ opacity: d.actionDisabled ? 0.4 : 1 }}>
              <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
                Mark paid
              </AppText>
            </View>
          ) : null}
          {d.pauseLabel != null ? (
            <View layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }} gestureRecognizers={[pauseTap]} style={{ opacity: d.actionDisabled ? 0.4 : 1 }}>
              <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                {d.pauseLabel}
              </AppText>
            </View>
          ) : null}
        </View>
        {d.hasBorderBottom ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
      </View>
    )
  },
  emptyTab: ({ item }) => {
    const d = item.data
    return (
      <Plate>
        <View layout={{ alignItems: 'flex-start', gap: 16 }}>
          <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={2}>
            {d.text}
          </AppText>
          <SilverButton label="Add a reminder" variant="secondary" onPress={() => onAddReminder?.()} />
        </View>
      </Plate>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      hero: (before, after) =>
        before.data.name === after.data.name &&
        before.data.sealLabel === after.data.sealLabel &&
        before.data.subLabel === after.data.subLabel,
      timing: () => true,
      sectionHeader: () => true,
      tabs: (before, after) =>
        before.data.upcomingLabel === after.data.upcomingLabel &&
        before.data.dueTodayLabel === after.data.dueTodayLabel &&
        before.data.upcomingSelected === after.data.upcomingSelected &&
        before.data.dueTodaySelected === after.data.dueTodaySelected,
      reminder: (before, after) =>
        before.data.id === after.data.id &&
        before.data.name === after.data.name &&
        before.data.metaLabel === after.data.metaLabel &&
        before.data.noteLabel === after.data.noteLabel &&
        before.data.noteLines === after.data.noteLines &&
        before.data.badgeLabel === after.data.badgeLabel &&
        before.data.badgeIsSeal === after.data.badgeIsSeal &&
        before.data.paused === after.data.paused &&
        before.data.markPaid === after.data.markPaid &&
        before.data.pauseLabel === after.data.pauseLabel &&
        before.data.actionDisabled === after.data.actionDisabled &&
        before.data.rowPadTop === after.data.rowPadTop &&
        before.data.rowPadBottom === after.data.rowPadBottom &&
        before.data.platePos === after.data.platePos &&
        before.data.hasBorderBottom === after.data.hasBorderBottom,
      emptyTab: (before, after) => before.data.text === after.data.text && before.data.lines === after.data.lines,
    },
  })
}

/** Mobile grouping: ACTIVE + overdue/due-today leads Due Today; everything else Upcoming. */
function groupReminders(reminders: ReminderInterface[]) {
  const dueToday: ReminderInterface[] = []
  const upcoming: ReminderInterface[] = []
  for (const r of reminders) {
    if (r.status === 'ACTIVE' && (r.is_overdue || r.is_due_today)) dueToday.push(r)
    else upcoming.push(r)
  }
  dueToday.sort((a, b) => new Date(b.next_due_date).getTime() - new Date(a.next_due_date).getTime())
  upcoming.sort((a, b) => new Date(a.next_due_date).getTime() - new Date(b.next_due_date).getTime())
  return { dueToday, upcoming }
}

function toReminderData(
  r: ReminderInterface,
  index: number,
  count: number,
  busyId: number | null,
): ReminderData {
  const isPaused = r.status === 'PAUSED'
  const isOverdue = r.status === 'ACTIVE' && r.days_until_due < 0
  const isDueToday = r.status === 'ACTIVE' && r.days_until_due === 0
  const badgeLabel = isPaused
    ? 'Paused'
    : isOverdue
      ? `Overdue ${Math.abs(r.days_until_due)}d`
      : isDueToday
        ? 'Due today'
        : `in ${r.days_until_due}d`
  const note = r.note?.trim() ? r.note.trim() : null
  const isLast = index === count - 1
  const platePos: PlatePos = count === 1 ? 'single' : index === 0 ? 'first' : isLast ? 'last' : 'middle'

  return {
    id: r.id,
    name: r.name,
    metaLabel:
      `${RECURRENCE_LABELS[r.recurrence]} · Due ${formatFriendlyDate(String(r.next_due_date))}` +
      (r.recurrence !== 'daily' && r.notification_mode === 'custom' ? ' · Custom timing' : ''),
    noteLabel: note,
    noteLines: note != null && note.length > 48 ? 2 : 1,
    badgeLabel,
    badgeIsSeal: isOverdue || isDueToday,
    paused: isPaused,
    markPaid: r.status === 'ACTIVE' && (r.is_overdue || r.is_due_today),
    pauseLabel: r.status === 'COMPLETED' ? null : r.status === 'PAUSED' ? 'Resume' : 'Pause',
    actionDisabled: busyId != null,
    rowPadTop: index === 0 ? 0 : 14,
    rowPadBottom: isLast ? 0 : 14,
    platePos,
    hasBorderBottom: !isLast,
  }
}

type ListItem =
  | { type: 'hero'; key: string; data: HeroData; height: number }
  | { type: 'timing'; key: string; data: Record<string, never> }
  | { type: 'sectionHeader'; key: string; data: Record<string, never>; height: number }
  | { type: 'tabs'; key: string; data: TabsData; height: number }
  | { type: 'reminder'; key: string; data: ReminderData; height: number }
  | { type: 'emptyTab'; key: string; data: EmptyTabData; height: number }

function heroData(reminders: ReminderInterface[]): HeroData {
  const active = reminders.filter((r) => r.status === 'ACTIVE')
  if (active.length === 0) return { name: null, sealLabel: null, subLabel: '' }
  const nextDue = active.reduce((a, b) =>
    new Date(a.next_due_date).getTime() <= new Date(b.next_due_date).getTime() ? a : b,
  )
  const urgent = nextDue.is_overdue || nextDue.is_due_today
  return {
    name: nextDue.name,
    sealLabel: urgent ? (nextDue.is_overdue ? 'Overdue' : 'Due today') : null,
    subLabel: `${formatFriendlyDate(String(nextDue.next_due_date))} · ${active.length} active ${
      active.length === 1 ? 'reminder' : 'reminders'
    }`,
  }
}

function heroHeight(d: HeroData): number {
  if (d.name == null) return 44 + 20 + 8 + 20
  // Label + name (28) with 12px gaps around the optional seal, then subline.
  return 44 + 20 + 8 + 28 + (d.sealLabel != null ? 12 + 26 + 12 : 12) + 20
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready' }

export function RemindersScreen() {
  const { error, isVisible, hideError, showError } = useErrorModal()
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [reminders, setReminders] = useState<ReminderInterface[] | null>(null)
  const [tab, setTab] = useState<Tab>('upcoming')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [sheetVisible, setSheetVisible] = useState(false)
  const [editingReminder, setEditingReminder] = useState<ReminderInterface | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const remindersRef = useRef<ReminderInterface[]>([])

  function applyReminders(list: ReminderInterface[]) {
    remindersRef.current = list
    setReminders(list)
  }

  async function reloadAndSync() {
    const list = await getAllReminders()
    applyReminders(list)
    try {
      await syncReminderNotifications(list)
    } catch {
      // ignored -- notifications resync on next launch/change
    }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const list = await getAllReminders()
        if (cancelled) return
        applyReminders(list)
        setState({ status: 'ready' })
        setRefreshing(false)
      } catch (err) {
        if (!cancelled) {
          setRefreshing(false)
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey])

  // Rebuild all cells whenever anything they render changes.
  useEffect(() => {
    if (!reminders || state.status !== 'ready') return
    const groups = groupReminders(reminders)
    const listForTab = tab === 'upcoming' ? groups.upcoming : groups.dueToday
    const hero = heroData(reminders)

    const items: ListItem[] = [
      { type: 'hero', key: 'hero', data: hero, height: heroHeight(hero) },
      // No height: the shared timing card sizes (and expands) itself.
      { type: 'timing', key: 'timing', data: {} },
      { type: 'sectionHeader', key: 'section-header', data: {}, height: 52 },
      {
        type: 'tabs',
        key: 'tabs',
        data: {
          upcomingLabel: `Upcoming${groups.upcoming.length > 0 ? ` (${groups.upcoming.length})` : ''}`,
          dueTodayLabel: `Due Today${groups.dueToday.length > 0 ? ` (${groups.dueToday.length})` : ''}`,
          upcomingSelected: tab === 'upcoming',
          dueTodaySelected: tab === 'due_today',
        },
        height: 68,
      },
    ]

    if (listForTab.length > 0) {
      listForTab.forEach((r, i) => {
        const data = toReminderData(r, i, listForTab.length, busyId)
        const contentH =
          20 + 4 + 20 + (data.noteLabel != null ? 4 + 20 * data.noteLines : 0) + 4 + 44
        const height =
          (data.platePos === 'first' || data.platePos === 'single' ? 16 : 0) +
          data.rowPadTop +
          contentH +
          data.rowPadBottom +
          (data.hasBorderBottom ? 1 : 0) +
          (data.platePos === 'last' || data.platePos === 'single' ? 16 : 0)
        items.push({ type: 'reminder', key: String(r.id), data, height })
      })
    } else {
      const text =
        tab === 'upcoming'
          ? 'Reminders you add will appear here.'
          : 'Reminders that are due today or overdue will appear here.'
      const lines = tab === 'upcoming' ? 1 : 2
      items.push({ type: 'emptyTab', key: 'empty-tab', data: { text, lines }, height: 32 + 20 * lines + 16 + 48 })
    }

    dataSource.replaceData(items)
  }, [dataSource, reminders, tab, busyId, state.status])

  async function handleTogglePause(id: number) {
    const reminder = remindersRef.current.find((r) => r.id === id)
    if (!reminder || reminder.status === 'COMPLETED') return
    setActionError(null)
    setBusyId(id)
    try {
      if (reminder.status === 'PAUSED') {
        await updateReminder(id, { status: 'ACTIVE' })
      } else {
        await pauseReminder(id)
      }
    } catch (err) {
      setBusyId(null)
      setActionError(err instanceof Error ? err.message : String(err))
      return
    }
    try {
      await reloadAndSync()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleMarkPaid(id: number) {
    const reminder = remindersRef.current.find((r) => r.id === id)
    if (!reminder || reminder.status !== 'ACTIVE') return
    if (!reminder.is_overdue && !reminder.is_due_today) return
    setActionError(null)
    setBusyId(id)
    try {
      const next = computeNextDueDate(
        new Date(reminder.next_due_date),
        reminder.recurrence,
        reminder.recurrence_interval_days,
      )
      if (next) {
        await updateReminder(id, { next_due_date: next.toISOString() })
      } else {
        // One-time: no next cycle, and mobile considers it done by deleting.
        await deleteReminder(id)
      }
    } catch (err) {
      setBusyId(null)
      setActionError(err instanceof Error ? err.message : String(err))
      return
    }
    try {
      await reloadAndSync()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(id: number) {
    setDeleting(true)
    try {
      await deleteReminder(id)
      setDeletingId(null)
      await reloadAndSync()
    } catch (err) {
      setDeletingId(null)
      showError({ message: err instanceof Error ? err.message : 'Failed to delete reminder' })
    } finally {
      setDeleting(false)
    }
  }

  async function handleRefresh() {
    if (refreshing) return
    setRefreshing(true)
    setActionError(null)
    try {
      await reloadAndSync()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setRefreshing(false)
    }
  }

  function openAddSheet() {
    setEditingReminder(null)
    setSheetVisible(true)
  }

  function openEditSheet(id: number) {
    const reminder = remindersRef.current.find((r) => r.id === id)
    if (!reminder) return
    setEditingReminder(reminder)
    setSheetVisible(true)
  }

  async function handleSheetSaved() {
    setActionError(null)
    try {
      const list = await getAllReminders()
      applyReminders(list)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    }
  }

  onAddReminder = openAddSheet
  onTogglePause = (id) => {
    void handleTogglePause(id)
  }
  onMarkPaid = (id) => {
    void handleMarkPaid(id)
  }
  onReminderTap = (id) => {
    openEditSheet(id)
  }
  onDeleteRequest = (id) => setDeletingId(id)
  onTabSelect = (next) => setTab(next)

  const reload = () => setReloadKey((k) => k + 1)

  return (
    <ScreenFrame
      title="Reminders"
      onBack={goBack}
      dock={false}
      right={<PageAddButton label="Add reminder" onPress={openAddSheet} keepInTab />}
    >
      <ErrorModal visible={isVisible} error={error} onClose={hideError} />
      {actionError != null ? (
        <View layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8 }}>
          <AppText fontSize={13} lineHeight={18} color={palette.ember} numberOfLines={2}>
            {actionError}
          </AppText>
        </View>
      ) : null}
      {busyId != null ? (
        <View layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 4 }}>
          <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
            Updating reminder…
          </AppText>
        </View>
      ) : null}

      {state.status === 'loading' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <LoadingRows count={4} />
          </ScrollViewContent>
        </ScrollView>
      ) : state.status === 'error' ? (
        <ScrollView layout={{ flex: 1 }}>
          <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
            <ErrorState message={state.message} onRetry={reload} />
          </ScrollViewContent>
        </ScrollView>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={120}
          contentPadding={{ top: 8, right: CONTENT_INSET, bottom: 40, left: CONTENT_INSET }}
          refreshControl={{ onRefresh: () => void handleRefresh(), refreshing }}
          layout={{ flex: 1 }}
        />
      )}

      <ReminderSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        reminder={editingReminder}
        onSaved={handleSheetSaved}
      />
      <ConfirmDeleteModal
        visible={deletingId != null}
        title="Delete this reminder?"
        description="This can't be undone. Any scheduled notifications for it will be cancelled."
        onCancel={() => setDeletingId(null)}
        onConfirm={() => {
          if (deletingId != null) void handleDelete(deletingId)
        }}
        isLoading={deleting}
      />
    </ScreenFrame>
  )
}
