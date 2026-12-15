import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ScrollViewContent, TapGestureRecognizer, View, type StyleProps, type ViewProps } from 'nitro-ui-renderer'
import { AppText } from '../components/silver/app-text'
import { ErrorState, LoadingRows } from '../components/silver/screen-state'
import { HeroCard } from '../components/silver/hero-card'
import { PageAddButton } from '../components/silver/page-add'
import { Plate } from '../components/silver/plate'
import { PullRefreshScroll } from '../components/silver/pull-refresh'
import { ScreenFrame } from '../components/silver/screen-frame'
import { Seal } from '../components/silver/seal'
import { SilverButton } from '../components/silver/silver-button'
import { SilverIcon } from '../components/silver/silver-icon'
import { ConfirmDeleteModal } from '../components/modal/confirm-delete-modal'
import { ErrorModal } from '../components/modal/error-modal'
import { useErrorModal } from '../components/modal/useErrorModal'
import { ReminderSheet } from '../components/reminders/reminder-sheet'
import { NotificationTimingCard } from '../components/reminders/notification-timing-card'
import { haptic } from '../constants/motion'
import { CONTENT_INSET, palette } from '../constants/palette'
import { formatFriendlyDate } from '../constants/format'
import { goBack } from '../hooks/use-destination-nav'
import type { ReminderInterface } from '../interface/reminder'
import { computeNextDueDate } from '../local/reminder-recurrence'
import { useDeleteReminder, useGetReminders, useUpdateReminder } from '../services/reminder'
import { syncReminderNotifications } from '../services/reminder-notifications'

// Pixel-exact port of mobile/components/reminders/index.tsx: HeroCard naming
// the next reminder due (22/28 semibold, not a verdict figure), the shared
// NotificationTimingCard, "Your reminders" with Upcoming / Due Today
// segmented tabs (selected = verdigris-deep fill + verdigris-lt border), and
// reminder rows in one plate with the gold-pencil Edit / ember Delete footer.
// Rendered as a ScrollView of real Plates (as mobile) rather than List-cell
// plate segments: the List version showed seams/square corners between rows
// (the Goals fix, ece16c0). Pull-to-refresh is the shared PullRefreshScroll
// wrapper (Goals/Home pattern).
// Divergences (nitro additions kept): the Mark paid and Pause/Resume footer
// actions (mobile has neither), and screen-state loading/error plates.

type Tab = 'upcoming' | 'due_today'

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
type ReminderData = {
  id: number
  name: string
  metaLabel: string
  noteLabel: string | null
  badgeLabel: string
  badgeIsSeal: boolean
  paused: boolean
  markPaid: boolean
  pauseLabel: string | null
  actionDisabled: boolean
  isLast: boolean
}

/** Mobile Pressable/TouchableOpacity row: a View carrying a tap recognizer. */
function TapBox({
  onPress,
  layout,
  style,
  disabled,
  children,
}: {
  onPress: () => void
  layout?: ViewProps['layout']
  style?: StyleProps
  disabled?: boolean
  children?: ReactNode
}) {
  const latest = useRef({ onPress, disabled })
  latest.current = { onPress, disabled }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (!latest.current.disabled) latest.current.onPress()
    }
    return recognizer
  }, [])
  return (
    <View isUserInteractionEnabled={!disabled} layout={layout} style={style} gestureRecognizers={[tap]}>
      {children}
    </View>
  )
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

function toReminderData(r: ReminderInterface, index: number, count: number, busyId: number | null): ReminderData {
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

  return {
    id: r.id,
    name: r.name,
    metaLabel:
      `${RECURRENCE_LABELS[r.recurrence]} · Due ${formatFriendlyDate(String(r.next_due_date))}` +
      (r.recurrence !== 'daily' && r.notification_mode === 'custom' ? ' · Custom timing' : ''),
    noteLabel: note,
    badgeLabel,
    badgeIsSeal: isOverdue || isDueToday,
    paused: isPaused,
    markPaid: r.status === 'ACTIVE' && (r.is_overdue || r.is_due_today),
    pauseLabel: r.status === 'COMPLETED' ? null : r.status === 'PAUSED' ? 'Resume' : 'Pause',
    actionDisabled: busyId != null,
    isLast: index === count - 1,
  }
}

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

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready' }

export function RemindersScreen() {
  const { error, isVisible, hideError, showError } = useErrorModal()
  const [tab, setTab] = useState<Tab>('upcoming')
  const [previewSkeleton, setPreviewSkeleton] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [sheetVisible, setSheetVisible] = useState(false)
  const [editingReminder, setEditingReminder] = useState<ReminderInterface | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Mobile parity (mobile/components/reminders/index.tsx): the list is the
  // useGetReminders query and mutations invalidate ["reminders"]. The
  // loading/error plates show only when there is no cached list yet, so a
  // failed post-action refetch keeps the list up with the inline action
  // error, as before.
  const remindersQuery = useGetReminders()
  const { mutateAsync: updateReminder } = useUpdateReminder()
  const { mutateAsync: deleteReminder, isPending: deleting } = useDeleteReminder()
  const reminders = remindersQuery.data ?? null
  const state: LoadState =
    remindersQuery.isError && reminders == null
      ? {
          status: 'error',
          message: remindersQuery.error instanceof Error ? remindersQuery.error.message : String(remindersQuery.error),
        }
      : reminders == null
        ? { status: 'loading' }
        : { status: 'ready' }

  const groups = reminders ? groupReminders(reminders) : { dueToday: [] as ReminderInterface[], upcoming: [] as ReminderInterface[] }
  const listForTab = tab === 'upcoming' ? groups.upcoming : groups.dueToday
  const hero = reminders ? heroData(reminders) : { name: null, sealLabel: null, subLabel: '' }

  // Refetch (the query fn is getAllReminders) so the manual notification
  // sync below always runs against the post-mutation list, as the old
  // reloadAndSync did. Throws on a failed refetch so callers surface it in
  // the inline action error rather than the error plate.
  async function reloadAndSync() {
    const result = await remindersQuery.refetch()
    if (result.error) throw result.error
    const list = result.data
    if (!list) return
    try {
      await syncReminderNotifications(list)
    } catch {
      // ignored -- notifications resync on next launch/change
    }
  }

  async function handleTogglePause(id: number) {
    const reminder = reminders?.find((r) => r.id === id)
    if (!reminder || reminder.status === 'COMPLETED') return
    setActionError(null)
    setBusyId(id)
    try {
      // No pause hook exists (and mobile has no pause control — this footer
      // action is a nitro addition): the local pauseReminder was exactly
      // updateReminder(id, { status: 'PAUSED' }), so toggling the status
      // through useUpdateReminder keeps identical semantics.
      if (reminder.status === 'PAUSED') {
        await updateReminder({ id, data: { status: 'ACTIVE' } })
      } else {
        await updateReminder({ id, data: { status: 'PAUSED' } })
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
    const reminder = reminders?.find((r) => r.id === id)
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
        await updateReminder({ id, data: { next_due_date: next.toISOString() } })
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
    try {
      await deleteReminder(id)
      setDeletingId(null)
      await reloadAndSync()
    } catch (err) {
      setDeletingId(null)
      showError({ message: err instanceof Error ? err.message : 'Failed to delete reminder' })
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
    const reminder = reminders?.find((r) => r.id === id)
    if (!reminder) return
    setEditingReminder(reminder)
    setSheetVisible(true)
  }

  function selectTab(next: Tab) {
    if (next === tab) return
    haptic.select()
    setTab(next)
  }

  // The sheet's mutations already invalidate ["reminders"], so this explicit
  // refetch is redundant but harmless — kept (with the onSaved signature) as
  // the sheet's saved signal, refreshing the list exactly as before.
  async function handleSheetSaved() {
    setActionError(null)
    try {
      const result = await remindersQuery.refetch()
      if (result.error) throw result.error
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    }
  }

  function renderReminderRow(r: ReminderInterface, index: number) {
    const d = toReminderData(r, index, listForTab.length, busyId)
    const open = () => openEditSheet(r.id)
    return (
      <View key={r.id} style={{ opacity: d.paused ? 0.6 : 1 }}>
        <View layout={{ paddingTop: index === 0 ? 0 : 14, paddingBottom: d.isLast ? 0 : 14 }}>
          <TapBox onPress={open}>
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
            <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 4 }}>
              {d.metaLabel}
            </AppText>
            {d.noteLabel != null ? (
              <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} layout={{ marginTop: 4 }} numberOfLines={2}>
                {d.noteLabel}
              </AppText>
            ) : null}
          </TapBox>
          <View layout={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 24, marginTop: 4 }}>
            <TapBox onPress={open} layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <SilverIcon name="pencil-outline" size={16} color={palette.gold} />
              <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                Edit
              </AppText>
            </TapBox>
            <TapBox
              onPress={() => setDeletingId(r.id)}
              disabled={d.actionDisabled}
              layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}
              style={{ opacity: d.actionDisabled ? 0.4 : 1 }}
            >
              <SilverIcon name="trash-outline" size={16} color={palette.ember} />
              <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.ember} numberOfLines={1} iosRenderer="core-text">
                Delete
              </AppText>
            </TapBox>
            {/* Round-3 nitro actions (mobile rows have no equivalent). */}
            {d.markPaid ? (
              <TapBox
                onPress={() => void handleMarkPaid(r.id)}
                disabled={d.actionDisabled}
                layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                style={{ opacity: d.actionDisabled ? 0.4 : 1 }}
              >
                <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.verdigrisLt} numberOfLines={1} iosRenderer="core-text">
                  Mark paid
                </AppText>
              </TapBox>
            ) : null}
            {d.pauseLabel != null ? (
              <TapBox
                onPress={() => void handleTogglePause(r.id)}
                disabled={d.actionDisabled}
                layout={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}
                style={{ opacity: d.actionDisabled ? 0.4 : 1 }}
              >
                <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
                  {d.pauseLabel}
                </AppText>
              </TapBox>
            ) : null}
          </View>
        </View>
        {!d.isLast ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
      </View>
    )
  }

  const reload = () => {
    void remindersQuery.refetch()
  }

  return (
    <ScreenFrame
      title="Reminders"
      onBack={goBack}
      dock={false}
      right={<PageAddButton label="Add reminder" onPress={openAddSheet} keepInTab />}
      devSkeleton={{ active: previewSkeleton, onToggle: () => setPreviewSkeleton((v) => !v) }}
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

      <PullRefreshScroll onRefresh={() => handleRefresh()}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
          {state.status === 'loading' || previewSkeleton ? (
            <LoadingRows count={4} />
          ) : state.status === 'error' ? (
            <ErrorState message={state.message} onRetry={reload} />
          ) : (
            <>
              <HeroCard>
                <AppText fontWeight="medium" fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                  Next due
                </AppText>
                {hero.name != null ? (
                  <View layout={{ marginTop: 8, gap: 12 }}>
                    <AppText fontWeight="semibold" fontSize={22} lineHeight={28} color={palette.inkBright} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                      {hero.name}
                    </AppText>
                    {hero.sealLabel != null ? <Seal label={hero.sealLabel} /> : null}
                    <AppText fontSize={14} lineHeight={20} color={palette.ink} numberOfLines={1} iosRenderer="core-text">
                      {hero.subLabel}
                    </AppText>
                  </View>
                ) : (
                  <AppText fontSize={14} lineHeight={20} color={palette.ink} layout={{ marginTop: 8 }} numberOfLines={1} iosRenderer="core-text">
                    Nothing is scheduled.
                  </AppText>
                )}
              </HeroCard>

              <View layout={{ marginTop: 16 }}>
                <NotificationTimingCard />
              </View>

              <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} layout={{ marginTop: 28 }}>
                Your reminders
              </AppText>

              <View layout={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 12, paddingBottom: 12 }}>
                <TapBox
                  onPress={() => selectTab('upcoming')}
                  layout={{ minHeight: 44, justifyContent: 'center', borderWidth: 1, paddingHorizontal: 16 }}
                  style={{
                    borderColor: tab === 'upcoming' ? palette.verdigrisLt : palette.inkSoft,
                    background: tab === 'upcoming' ? palette.verdigrisDeep : 'transparent',
                    cornerRadius: 999,
                  }}
                >
                  <AppText fontWeight={tab === 'upcoming' ? 'semibold' : 'regular'} fontSize={14} lineHeight={20} color={tab === 'upcoming' ? palette.inkBright : palette.ink} numberOfLines={1} iosRenderer="core-text">
                    {`Upcoming${groups.upcoming.length > 0 ? ` (${groups.upcoming.length})` : ''}`}
                  </AppText>
                </TapBox>
                <TapBox
                  onPress={() => selectTab('due_today')}
                  layout={{ minHeight: 44, justifyContent: 'center', borderWidth: 1, paddingHorizontal: 16 }}
                  style={{
                    borderColor: tab === 'due_today' ? palette.verdigrisLt : palette.inkSoft,
                    background: tab === 'due_today' ? palette.verdigrisDeep : 'transparent',
                    cornerRadius: 999,
                  }}
                >
                  <AppText fontWeight={tab === 'due_today' ? 'semibold' : 'regular'} fontSize={14} lineHeight={20} color={tab === 'due_today' ? palette.inkBright : palette.ink} numberOfLines={1} iosRenderer="core-text">
                    {`Due Today${groups.dueToday.length > 0 ? ` (${groups.dueToday.length})` : ''}`}
                  </AppText>
                </TapBox>
              </View>

              {listForTab.length > 0 ? (
                <Plate>{listForTab.map((r, i) => renderReminderRow(r, i))}</Plate>
              ) : (
                <Plate>
                  <View layout={{ alignItems: 'flex-start', gap: 16 }}>
                    <AppText fontSize={14} lineHeight={20} color={palette.inkSoft} numberOfLines={2}>
                      {tab === 'upcoming'
                        ? 'Reminders you add will appear here.'
                        : 'Reminders that are due today or overdue will appear here.'}
                    </AppText>
                    <SilverButton label="Add a reminder" variant="secondary" onPress={openAddSheet} />
                  </View>
                </Plate>
              )}
            </>
          )}
        </ScrollViewContent>
      </PullRefreshScroll>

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
