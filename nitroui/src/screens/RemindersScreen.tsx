import { useEffect, useRef, useState } from 'react'
import { List, ListDataSource, TapGestureRecognizer, Text, View, type ListRenderers } from 'nitro-ui-renderer'
import { fontDisplay } from '../theme/fonts'
import { ReminderSheet } from '../components/reminders/reminder-sheet'
import { PageAddButton } from '../components/silver/page-add'
import { SilverButton } from '../components/silver/silver-button'
import { palette } from '../constants/palette'
import type { ReminderInterface, ReminderRecurrence } from '../interface/reminder'
import { computeNextDueDate } from '../local/reminder-recurrence'
import { deleteReminder, getAllReminders, pauseReminder, updateReminder } from '../local/reminder-service'
import { syncReminderNotifications } from '../services/reminder-notifications'

// Real Reminders list: name, recurrence, next due date and paused state per
// row, with a per-row Pause/Resume action. Rendering follows
// TransactionsScreen: `List` (native recycled cells via ListDataSource).
// Note: ReminderInterface has no amount/category field in this port, so
// there is nothing monetary to show per row — `note` is surfaced instead.
// Create/edit/delete live in ReminderSheet (opened by the header "+"
// button, or by tapping a row to edit it); saving there reloads this list
// via onSaved. Mark paid (ACTIVE reminders that are due today or overdue):
// recurring reminders advance one cycle via computeNextDueDate +
// updateReminder(next_due_date); a one-time reminder has no next cycle, so
// it is deleted (mobile: a one-time reminder is done by deleting it).
// Both paths reload and resync notifications, like pause/resume below.
// Pull-to-refresh uses List's refreshControl. TODO(real port):
// remount/rebind on theme change. Mobile has no user-facing pause control
// (pause is internal, e.g. a liability paid off); pause/resume here is
// wired per the screen brief -- pauseReminder() pauses, resume goes
// through updateReminder(status).

type RowData = {
  id: number
  title: string
  subtitle: string
  badge: string | null
  badgeColor: string
  actionLabel: string | null
  actionDisabled: boolean
  /** "Mark paid" for ACTIVE reminders due today/overdue; otherwise null. */
  markPaidLabel: string | null
}

type Rows = { reminder: RowData }

// List renderers are module-scope (see TransactionsScreen), so the per-row
// pause/resume handler is handed over through this module variable, updated
// on every render of the screen below. Recycled cells re-render with the
// row's own id, and SilverButton keeps its own latest-props ref.
let onTogglePause: ((id: number) => void) | null = null
let onMarkPaid: ((id: number) => void) | null = null
let onReminderTap: ((id: number) => void) | null = null

const renderers: ListRenderers<Rows> = {
  reminder: ({ item }) => {
    const d = item.data
    // Fresh recognizer per cell bind: recycled cells rebind with a new id.
    // Attached to the text area only, so tapping Pause/Resume does not also
    // open the edit sheet.
    const tap = new TapGestureRecognizer()
    tap.onTap = () => onReminderTap?.(d.id)
    return (
      <View
        layout={{ flexDirection: 'row', alignItems: 'center', padding: 12, marginBottom: 8 }}
        style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 12 }}
      >
        <View layout={{ flex: 1 }} gestureRecognizers={[tap]}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.title}
          </Text>
          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {d.subtitle}
          </Text>
          {d.badge != null ? (
            <Text color={d.badgeColor} fontSize={11} fontWeight="medium" layout={{ marginTop: 2 }} numberOfLines={1} iosRenderer="core-text">
              {d.badge}
            </Text>
          ) : null}
        </View>
        {d.markPaidLabel != null ? (
          <SilverButton
            label={d.markPaidLabel}
            variant="text"
            disabled={d.actionDisabled}
            onPress={() => onMarkPaid?.(d.id)}
          />
        ) : null}
        {d.actionLabel != null ? (
          <SilverButton
            label={d.actionLabel}
            variant="text"
            disabled={d.actionDisabled}
            onPress={() => onTogglePause?.(d.id)}
          />
        ) : null}
      </View>
    )
  },
}

function createDataSource() {
  return new ListDataSource<Rows>({
    isContentEqualByType: {
      reminder: (before, after) =>
        before.data.id === after.data.id &&
        before.data.title === after.data.title &&
        before.data.subtitle === after.data.subtitle &&
        before.data.badge === after.data.badge &&
        before.data.badgeColor === after.data.badgeColor &&
        before.data.actionLabel === after.data.actionLabel &&
        before.data.actionDisabled === after.data.actionDisabled &&
        before.data.markPaidLabel === after.data.markPaidLabel,
    },
  })
}

// Mirror mobile/components/reminders/reminder-options.ts.
const RECURRENCE_LABELS: Record<ReminderRecurrence, string> = {
  one_time: 'One-time',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Annually',
  custom: 'Custom',
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

function dueHint(r: ReminderInterface): string {
  if (r.status !== 'ACTIVE') return ''
  if (r.is_overdue || r.days_until_due < 0) return ` · Overdue ${Math.abs(r.days_until_due)}d`
  if (r.is_due_today || r.days_until_due === 0) return ' · Due today'
  if (r.days_until_due === 1) return ' · Tomorrow'
  return ` · in ${r.days_until_due}d`
}

function toRow(r: ReminderInterface, busyId: number | null): RowData {
  const recurrenceLabel =
    r.recurrence === 'custom' && r.recurrence_interval_days != null
      ? `Every ${r.recurrence_interval_days} ${r.recurrence_interval_days === 1 ? 'day' : 'days'}`
      : RECURRENCE_LABELS[r.recurrence]
  const subtitle = `${recurrenceLabel} · Due ${formatDate(r.next_due_date)}${dueHint(r)}`

  let badge: string | null = null
  let badgeColor: string = palette.gold
  if (r.status === 'PAUSED') {
    badge = 'Paused'
    badgeColor = palette.inkFaint
  } else if (r.status === 'COMPLETED') {
    badge = 'Completed'
    badgeColor = palette.inkFaint
  } else if (r.is_overdue) {
    badge = '⚠ Overdue'
    badgeColor = palette.ember
  } else if (r.is_due_today) {
    badge = 'Due today'
    badgeColor = palette.gold
  } else if (r.note?.trim()) {
    badge = r.note.trim()
    badgeColor = palette.inkSoft
  }

  return {
    id: r.id,
    title: r.name,
    subtitle,
    badge,
    badgeColor,
    actionLabel: r.status === 'COMPLETED' ? null : r.status === 'PAUSED' ? 'Resume' : 'Pause',
    actionDisabled: busyId != null,
    // Offered only when "paid now" is meaningful: ACTIVE and due today or
    // overdue. Future recurring reminders roll on their own when overdue
    // (advanceOverdueRecurringReminders runs inside getAllReminders).
    markPaidLabel: r.status === 'ACTIVE' && (r.is_overdue || r.is_due_today) ? 'Mark paid' : null,
  }
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; count: number; activeCount: number; pausedCount: number }

export function RemindersScreen() {
  const [dataSource] = useState(createDataSource)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [busyId, setBusyId] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [sheetVisible, setSheetVisible] = useState(false)
  const [editingReminder, setEditingReminder] = useState<ReminderInterface | null>(null)
  const remindersRef = useRef<ReminderInterface[]>([])

  function applyReminders(reminders: ReminderInterface[], nextBusyId: number | null) {
    remindersRef.current = reminders
    dataSource.replaceData(
      reminders.map((r) => ({ type: 'reminder' as const, key: String(r.id), data: toRow(r, nextBusyId), height: 84 })),
    )
    setState({
      status: 'ready',
      count: reminders.length,
      activeCount: reminders.filter((r) => r.status === 'ACTIVE').length,
      pausedCount: reminders.filter((r) => r.status === 'PAUSED').length,
    })
  }

  // Rebind rows with a new busy id so every row's buttons disable/enable
  // together while a mutation runs.
  function rebindRows(nextBusyId: number | null) {
    dataSource.replaceData(
      remindersRef.current.map((r) => ({ type: 'reminder' as const, key: String(r.id), data: toRow(r, nextBusyId), height: 84 })),
    )
  }

  // Reload after a mutation and resync scheduled notifications best-effort
  // (a sync failure must not undo the mutation UI).
  async function reloadAndSync() {
    const reminders = await getAllReminders()
    applyReminders(reminders, null)
    try {
      await syncReminderNotifications(reminders)
    } catch {
      // ignored -- notifications resync on next launch/change
    }
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        // getAllReminders(): remote-first with offline local-DB fallback,
        // ordered by next due date ASC (see reminder-service).
        const reminders = await getAllReminders()
        if (!cancelled) applyReminders(reminders, null)
      } catch (err) {
        if (!cancelled) {
          setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
        }
      }
    })()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataSource])

  async function handleTogglePause(id: number) {
    const reminder = remindersRef.current.find((r) => r.id === id)
    if (!reminder || reminder.status === 'COMPLETED') return
    setActionError(null)
    setBusyId(id)
    rebindRows(id)
    try {
      if (reminder.status === 'PAUSED') {
        await updateReminder(id, { status: 'ACTIVE' })
      } else {
        await pauseReminder(id)
      }
    } catch (err) {
      setBusyId(null)
      setActionError(err instanceof Error ? err.message : String(err))
      rebindRows(null)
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
    rebindRows(id)
    try {
      // One cycle ahead of the scheduled date. `last_paid_date` is not
      // persisted by either update path (local updateReminderLocal and
      // remote writableFields have no field for it), so the persisted
      // effect of paying is purely the advanced next_due_date; any cycles
      // still in the past are rolled by getAllReminders on the reload.
      const next = computeNextDueDate(
        new Date(reminder.next_due_date),
        reminder.recurrence,
        reminder.recurrence_interval_days,
      )
      if (next) {
        await updateReminder(id, { next_due_date: next.toISOString() })
      } else {
        // One-time: no next cycle (computeNextDueDate returns null), and
        // mobile considers a one-time reminder done by deleting it.
        await deleteReminder(id)
      }
    } catch (err) {
      setBusyId(null)
      setActionError(err instanceof Error ? err.message : String(err))
      rebindRows(null)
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

  // The sheet has already saved (create/update/delete) and resynced
  // notifications best-effort; reload so the list shows the change.
  async function handleSheetSaved() {
    setActionError(null)
    try {
      const reminders = await getAllReminders()
      applyReminders(reminders, null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    }
  }

  onTogglePause = (id) => {
    void handleTogglePause(id)
  }

  onMarkPaid = (id) => {
    void handleMarkPaid(id)
  }

  onReminderTap = (id) => {
    openEditSheet(id)
  }

  return (
    <View layout={{ flex: 1 }} style={{ background: palette.ground }}>
      <View layout={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
        <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color={palette.inkBright} font={fontDisplay} fontSize={26} numberOfLines={1} iosRenderer="core-text">
            Reminders
          </Text>
          <PageAddButton label="Add reminder" onPress={openAddSheet} keepInTab />
        </View>
        {state.status === 'ready' ? (
          <Text color={palette.inkSoft} fontSize={13} layout={{ marginTop: 4 }} numberOfLines={1} iosRenderer="core-text">
            {`${state.count} ${state.count === 1 ? 'reminder' : 'reminders'} · ${state.activeCount} active · ${state.pausedCount} paused`}
          </Text>
        ) : null}
        {actionError != null ? (
          <Text color={palette.ember} fontSize={13} fontWeight="medium" layout={{ marginTop: 6 }} numberOfLines={2}>
            {actionError}
          </Text>
        ) : null}
        {busyId != null ? (
          <Text color={palette.inkFaint} fontSize={12} layout={{ marginTop: 6 }} numberOfLines={1} iosRenderer="core-text">
            Updating reminder…
          </Text>
        ) : null}
      </View>

      {state.status === 'loading' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">Loading reminders…</Text>
        </View>
      ) : state.status === 'error' ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ember} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">Couldn’t load reminders</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8 }} numberOfLines={4}>{state.message}</Text>
        </View>
      ) : state.count === 0 ? (
        <View layout={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text color={palette.ink} fontWeight="semibold" numberOfLines={1} iosRenderer="core-text">No reminders yet</Text>
          <Text color={palette.inkSoft} layout={{ marginTop: 8, marginBottom: 16 }} numberOfLines={2}>Bills and payments you want a nudge for will appear here.</Text>
          <SilverButton label="Add a reminder" variant="secondary" onPress={openAddSheet} />
        </View>
      ) : (
        <List
          dataSource={dataSource}
          renderers={renderers}
          estimatedItemSize={84}
          contentPadding={{ top: 8, right: 20, bottom: 24, left: 20 }}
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
    </View>
  )
}
