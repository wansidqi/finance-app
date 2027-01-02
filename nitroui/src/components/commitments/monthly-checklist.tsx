import { useMemo, useRef, useState } from 'react'
import { TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { AnimatePresence, MotionView } from 'nitro-motion/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AppText } from '../silver/app-text'
import { EngravedBar } from '../silver/engraved-bar'
import { Plate } from '../silver/plate'
import { SilverIcon } from '../silver/silver-icon'
import { duration, easeOut, haptic } from '../../constants/motion'
import { palette } from '../../constants/palette'
import { periodContaining, periodLabel, shiftPeriod } from '../transactions/period'
import {
  checklistStepBounds,
  clearChecklistOverrides,
  getChecklistOverrideMonths,
  getChecklistOverrides,
  monthKeyOf,
  resolveChecklist,
  setChecklistOverride,
  type ChecklistRow,
} from '../../local/commitment-checklist'
import type { LiabilityInterface } from '../../interface/liability'
import { useGetTransactions } from '../../services/transaction'

type FormatRM = (value: number, options?: { decimals?: boolean; alwaysShow?: boolean }) => string

/** TapGestureRecognizer bound to a ref holding the latest callback. */
function useTap(onTap: () => void) {
  const latest = useRef(onTap)
  latest.current = onTap
  return useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => latest.current()
    return recognizer
  }, [])
}

function StepButton({
  icon,
  enabled,
  onPress,
}: {
  icon: 'chevron-back' | 'chevron-forward'
  enabled: boolean
  onPress: () => void
}) {
  const latest = useRef({ onPress, enabled })
  latest.current = { onPress, enabled }
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer()
    recognizer.onTap = () => {
      if (latest.current.enabled) {
        haptic.select()
        latest.current.onPress()
      }
    }
    return recognizer
  }, [])
  return (
    <View
      layout={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}
      style={{ opacity: enabled ? 1 : 0.3 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={icon} size={20} color={palette.verdigrisLt} />
    </View>
  )
}

/** 1px gold hairline used between rows and sections of the Plate. */
function Hairline({ marginTop = 0 }: { marginTop?: number }) {
  return <View layout={{ height: 1, marginTop }} style={{ background: palette.hairlineSoft }} />
}

function ChecklistRowView({
  row,
  formatRM,
  payOpen,
  busy,
  onToggle,
  onPay,
}: {
  row: ChecklistRow
  formatRM: FormatRM
  payOpen: boolean
  /** True while this row's override is saving (subtle dim + guard upstream). */
  busy?: boolean
  onToggle: () => void
  onPay: () => void
}) {
  const rowTap = useTap(onToggle)
  const payTap = useTap(onPay)
  const manual = row.manual

  return (
    <View
      layout={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 56 }}
      style={{ opacity: busy ? 0.55 : 1 }}
    >
      <View layout={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }} gestureRecognizers={[rowTap]}>
        <SilverIcon
          name={row.paid ? 'checkbox' : 'square-outline'}
          size={22}
          color={row.paid ? palette.verdigrisLt : palette.inkSoft}
        />
      </View>
      <View layout={{ flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center' }} gestureRecognizers={[rowTap]}>
        <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
          <AppText
            fontWeight="semibold"
            fontSize={15}
            lineHeight={20}
            color={row.paid ? palette.inkSoft : palette.inkBright}
            layout={{ flex: 1, minWidth: 0 }}
            numberOfLines={1}
            ellipsizeMode="tail"
            iosRenderer="core-text"
          >
            {row.liability.name}
          </AppText>
          <AppText
            fontWeight="semibold"
            fontSize={14}
            lineHeight={20}
            color={row.paid ? palette.inkSoft : palette.ink}
            numberOfLines={1}
            ellipsizeMode="tail"
            iosRenderer="core-text"
          >
            {`${formatRM(row.amount)}/month`}
          </AppText>
        </View>
        <AppText
          fontSize={12}
          lineHeight={16}
          color={manual ? palette.gold : palette.inkSoft}
          layout={{ marginTop: 2 }}
          numberOfLines={1}
          ellipsizeMode="tail"
          iosRenderer="core-text"
        >
          {row.statusLabel}
        </AppText>
      </View>
      {!row.paid ? (
        <View
          layout={{ minWidth: 48, height: 44, alignItems: 'center', justifyContent: 'center' }}
          gestureRecognizers={[payTap]}
        >
          <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.gold} numberOfLines={1} iosRenderer="core-text">
            {payOpen ? 'Hide' : 'Pay'}
          </AppText>
        </View>
      ) : null}
    </View>
  )
}

/**
 * Monthly paid/unpaid checklist for all liabilities (debts and commitments),
 * placed between HeroCard and the Debts/Commitments sections. Auto-detects
 * linked expense transactions for the selected month; manual overrides
 * (stored locally per month + liability) take precedence and can be reset
 * back to auto-detection.
 */
export function MonthlyChecklist({
  liabilities,
  formatRM,
  payOpenId,
  onTogglePay,
  onError,
}: {
  liabilities: LiabilityInterface[]
  formatRM: FormatRM
  payOpenId: number | null
  onTogglePay: (id: number) => void
  onError: (error: unknown) => void
}) {
  const queryClient = useQueryClient()
  const [period, setPeriod] = useState(() => periodContaining('month', new Date()))
  const monthKey = monthKeyOf(period)
  // Paid rows are a progressive disclosure: the daily view shows only what is
  // still due, and `showCompleted` opens the archived-for-review group.
  const [showCompleted, setShowCompleted] = useState(false)
  const [trackedMonthKey, setTrackedMonthKey] = useState(monthKey)

  const transactions = useGetTransactions().data ?? []
  const overridesQuery = useQuery({
    queryKey: ['commitment-checklist', monthKey],
    queryFn: () => getChecklistOverrides(monthKey),
  })
  const monthsQuery = useQuery({
    queryKey: ['commitment-checklist', 'months'],
    queryFn: getChecklistOverrideMonths,
  })
  const overrides = overridesQuery.data ?? {}
  const overrideMonths = monthsQuery.data ?? []

  const linkedTransactions = useMemo(
    () => transactions.filter((t) => t.liability_id != null),
    [transactions],
  )
  const rows = useMemo(
    () => resolveChecklist(liabilities, linkedTransactions, period, overrides),
    [liabilities, linkedTransactions, period, overrides],
  )
  // The header/progress always count EVERY row; only the list grouping hides
  // the paid ones, so the totals stay honest while the list stays decluttered.
  const activeRows = useMemo(() => rows.filter((r) => !r.paid), [rows])
  const completedRows = useMemo(() => rows.filter((r) => r.paid), [rows])
  const paidCount = completedRows.length
  const manualCount = Object.keys(overrides).length
  const bounds = useMemo(
    () => checklistStepBounds(period, linkedTransactions, overrideMonths),
    [period, linkedTransactions, overrideMonths],
  )

  // Archive model: the checklist opens on the current month. Previous (and,
  // when records exist, future) months are reached only via the stepper, and
  // the context row offers a one-tap return.
  const currentPeriod = periodContaining('month', new Date())
  const currentMonthKey = monthKeyOf(currentPeriod)
  const isCurrentMonth = monthKey === currentMonthKey
  const isFutureMonth = period.start.getTime() > currentPeriod.start.getTime()
  // "Dec" — keeps the all-caught-up title on one line even on narrow phones.
  const monthShort = periodLabel(period).slice(0, 3)
  const remainingCount = rows.length - paidCount
  const allPaid = rows.length > 0 && paidCount === rows.length
  const summary = allPaid
    ? 'All paid'
    : paidCount > 0
      ? `${paidCount} of ${rows.length} paid · ${remainingCount} left`
      : `${paidCount} of ${rows.length} paid`

  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const onTogglePayRef = useRef(onTogglePay)
  onTogglePayRef.current = onTogglePay

  const invalidateChecklist = (month: string) => {
    void queryClient.invalidateQueries({ queryKey: ['commitment-checklist', month] })
    void queryClient.invalidateQueries({ queryKey: ['commitment-checklist', 'months'] })
  }

  const setOverride = useMutation({
    mutationFn: ({ month, liabilityId, paid }: { month: string; liabilityId: number; paid: boolean }) =>
      setChecklistOverride(month, liabilityId, paid),
    onSuccess: (_data, vars) => invalidateChecklist(vars.month),
    onError: (err) => {
      haptic.error()
      onErrorRef.current({ message: err instanceof Error ? err.message : 'Could not save the checklist' })
    },
  })
  const resetOverrides = useMutation({
    mutationFn: (month: string) => clearChecklistOverrides(month),
    onSuccess: (_data, month) => invalidateChecklist(month),
    onError: (err) => {
      haptic.error()
      onErrorRef.current({ message: err instanceof Error ? err.message : 'Could not reset the checklist' })
    },
  })

  // The row whose override is currently saving, for a subtle per-row dim.
  const pendingToggleId = setOverride.isPending ? (setOverride.variables?.liabilityId ?? null) : null

  const completedTap = useTap(() => {
    haptic.select()
    setShowCompleted((open) => !open)
  })
  const backToCurrentTap = useTap(() => {
    haptic.select()
    setPeriod(periodContaining('month', new Date()))
  })
  const resetTap = useTap(() => {
    if (resetOverrides.isPending) return
    haptic.select()
    resetOverrides.mutate(monthKey)
  })

  // Keyed disclosure state, adjusted during render (the React-supported
  // "reset state when a prop changes" pattern): switching months always starts
  // with completed rows collapsed, with no post-paint expanded flash.
  if (monthKey !== trackedMonthKey) {
    setTrackedMonthKey(monthKey)
    setShowCompleted(false)
  }
  // Un-ticking the last completed row removes the group; keep the disclosure
  // state consistent so a later tick reopens in the default collapsed state.
  if (showCompleted && completedRows.length === 0) {
    setShowCompleted(false)
  }

  if (liabilities.length === 0) return null

  const step = (delta: number) => {
    setPeriod((p) => shiftPeriod(p, delta))
  }
  const toggleRow = (row: ChecklistRow) => {
    if (setOverride.isPending) return
    haptic.select()
    setOverride.mutate({ month: monthKey, liabilityId: row.liability.id, paid: !row.paid })
  }

  return (
    <>
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 12,
          paddingTop: 28,
          paddingBottom: 8,
        }}
      >
        <AppText
          fontWeight="semibold"
          fontSize={17}
          lineHeight={24}
          color={palette.inkBright}
          layout={{ flex: 1, minWidth: 0 }}
          numberOfLines={1}
          ellipsizeMode="tail"
          iosRenderer="core-text"
        >
          Monthly checklist
        </AppText>
        <AppText
          fontWeight="semibold"
          fontSize={13}
          lineHeight={20}
          color={allPaid ? palette.gold : palette.inkSoft}
          layout={{ flexShrink: 0 }}
          numberOfLines={1}
          ellipsizeMode="tail"
          iosRenderer="core-text"
        >
          {summary}
        </AppText>
      </View>
      <Plate>
        <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
          <StepButton icon="chevron-back" enabled={bounds.canBack} onPress={() => step(-1)} />
          <AppText
            fontWeight="semibold"
            fontSize={17}
            lineHeight={24}
            color={palette.inkBright}
            textAlign="center"
            layout={{ flex: 1 }}
            numberOfLines={1}
            iosRenderer="core-text"
          >
            {periodLabel(period)}
          </AppText>
          <StepButton icon="chevron-forward" enabled={bounds.canForward} onPress={() => step(1)} />
        </View>

        {!isCurrentMonth ? (
          <View layout={{ marginTop: 2 }}>
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                minHeight: 18,
                marginTop: 2,
              }}
            >
              <SilverIcon name="time-outline" size={12} color={palette.inkFaint} />
              <AppText
                fontSize={12}
                lineHeight={16}
                color={palette.inkFaint}
                numberOfLines={1}
                ellipsizeMode="tail"
                iosRenderer="core-text"
              >
                {isFutureMonth ? 'Future month' : 'Past month · edits still save'}
              </AppText>
            </View>
            <View layout={{ flexDirection: 'row', justifyContent: 'center', marginTop: 6 }}>
              <View
                layout={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  minHeight: 40,
                  paddingHorizontal: 16,
                  borderWidth: 1,
                }}
                style={{ background: palette.plateHi, cornerRadius: 20, borderColor: palette.hairline }}
                gestureRecognizers={[backToCurrentTap]}
              >
                <SilverIcon name="calendar-outline" size={13} color={palette.verdigrisLt} />
                <AppText
                  fontWeight="semibold"
                  fontSize={13}
                  lineHeight={18}
                  color={palette.verdigrisLt}
                  numberOfLines={1}
                  iosRenderer="core-text"
                >
                  Back to this month
                </AppText>
              </View>
            </View>
          </View>
        ) : null}

        <View layout={{ height: 8, justifyContent: 'center', marginTop: isCurrentMonth ? 4 : 8 }}>
          <View layout={{ position: 'absolute', left: 0, right: 0, height: 8 }} style={{ background: palette.plateHi, cornerRadius: 4 }} />
          <EngravedBar
            widthPercent={rows.length > 0 ? (paidCount / rows.length) * 100 : 0}
            height={8}
            tone={rows.length > 0 && paidCount === rows.length ? 'gold' : 'ok'}
          />
        </View>
        <Hairline marginTop={12} />

        {activeRows.map((row, i) => (
          <View key={row.liability.id}>
            <ChecklistRowView
              row={row}
              formatRM={formatRM}
              payOpen={payOpenId === row.liability.id}
              busy={pendingToggleId === row.liability.id}
              onToggle={() => toggleRow(row)}
              onPay={() => onTogglePayRef.current(row.liability.id)}
            />
            {i !== activeRows.length - 1 ? <Hairline /> : null}
          </View>
        ))}

        {activeRows.length === 0 && rows.length > 0 ? (
          <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, paddingBottom: 4 }}>
            <SilverIcon name="checkmark-circle-outline" size={28} color={palette.verdigrisLt} />
            <View layout={{ flex: 1, minWidth: 0 }}>
              <AppText
                fontWeight="semibold"
                fontSize={15}
                lineHeight={20}
                color={palette.inkBright}
                numberOfLines={1}
                ellipsizeMode="tail"
                iosRenderer="core-text"
              >
                {`Everything's paid for ${monthShort}`}
              </AppText>
              <AppText
                fontSize={12}
                lineHeight={16}
                color={palette.inkSoft}
                layout={{ marginTop: 2 }}
                numberOfLines={1}
                ellipsizeMode="tail"
                iosRenderer="core-text"
              >
                Nice — every payment is handled.
              </AppText>
            </View>
          </View>
        ) : null}

        {paidCount > 0 ? (
          <View>
            <Hairline marginTop={12} />
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                minHeight: 44,
              }}
              gestureRecognizers={[completedTap]}
            >
              <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                <AppText
                  fontWeight="semibold"
                  fontSize={14}
                  lineHeight={20}
                  color={palette.inkSoft}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  iosRenderer="core-text"
                >
                  Completed
                </AppText>
                <View
                  layout={{
                    minWidth: 22,
                    height: 20,
                    paddingHorizontal: 6,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  style={{ background: palette.plateHi, cornerRadius: 10 }}
                >
                  <AppText
                    fontWeight="semibold"
                    fontSize={12}
                    lineHeight={16}
                    color={palette.verdigrisLt}
                    numberOfLines={1}
                    iosRenderer="core-text"
                  >
                    {String(paidCount)}
                  </AppText>
                </View>
              </View>
              <SilverIcon
                name={showCompleted ? 'chevron-up' : 'chevron-down'}
                size={18}
                color={palette.inkFaint}
              />
            </View>
            <AnimatePresence initial={false}>
              {showCompleted ? (
                <MotionView
                  key="completed-rows"
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ type: 'timing', durationMs: duration.base, easing: easeOut }}
                >
                  {completedRows.map((row, i) => (
                    <View key={row.liability.id}>
                      <ChecklistRowView
                        row={row}
                        formatRM={formatRM}
                        payOpen={payOpenId === row.liability.id}
                        busy={pendingToggleId === row.liability.id}
                        onToggle={() => toggleRow(row)}
                        onPay={() => onTogglePayRef.current(row.liability.id)}
                      />
                      {i !== completedRows.length - 1 ? <Hairline /> : null}
                    </View>
                  ))}
                </MotionView>
              ) : null}
            </AnimatePresence>
          </View>
        ) : null}

        {manualCount > 0 ? (
          <View>
            <Hairline marginTop={12} />
            <View
              layout={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                minHeight: 40,
              }}
            >
              <AppText
                fontSize={12}
                lineHeight={16}
                color={palette.inkSoft}
                layout={{ flex: 1, minWidth: 0 }}
                numberOfLines={1}
                ellipsizeMode="tail"
                iosRenderer="core-text"
              >
                {`${manualCount} manual ${manualCount === 1 ? 'override' : 'overrides'}`}
              </AppText>
              <View
                layout={{ minHeight: 40, paddingHorizontal: 6, justifyContent: 'center', flexShrink: 0 }}
                gestureRecognizers={[resetTap]}
              >
                <AppText
                  fontWeight="semibold"
                  fontSize={14}
                  lineHeight={20}
                  color={palette.gold}
                  numberOfLines={1}
                  iosRenderer="core-text"
                >
                  {resetOverrides.isPending ? 'Resetting...' : 'Reset'}
                </AppText>
              </View>
            </View>
          </View>
        ) : null}
      </Plate>
    </>
  )
}
