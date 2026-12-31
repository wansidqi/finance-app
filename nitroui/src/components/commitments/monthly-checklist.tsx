import { useMemo, useRef, useState } from 'react'
import { TapGestureRecognizer, View } from 'nitro-ui-renderer'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AppText } from '../silver/app-text'
import { EngravedBar } from '../silver/engraved-bar'
import { Plate } from '../silver/plate'
import { SilverIcon } from '../silver/silver-icon'
import { haptic } from '../../constants/motion'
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

function ChecklistRowView({
  row,
  formatRM,
  payOpen,
  onToggle,
  onPay,
}: {
  row: ChecklistRow
  formatRM: FormatRM
  payOpen: boolean
  onToggle: () => void
  onPay: () => void
}) {
  const rowTap = useTap(onToggle)
  const payTap = useTap(onPay)
  const manual = row.manual

  return (
    <View layout={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 56 }}>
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
            color={palette.ink}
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
  const paidCount = rows.filter((r) => r.paid).length
  const manualCount = Object.keys(overrides).length
  const bounds = useMemo(
    () => checklistStepBounds(period, linkedTransactions, overrideMonths),
    [period, linkedTransactions, overrideMonths],
  )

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

  if (liabilities.length === 0) return null

  const step = (delta: number) => {
    setPeriod((p) => shiftPeriod(p, delta))
  }
  const toggleRow = (row: ChecklistRow) => {
    if (setOverride.isPending) return
    haptic.select()
    setOverride.mutate({ month: monthKey, liabilityId: row.liability.id, paid: !row.paid })
  }
  const resetTap = useTap(() => {
    if (resetOverrides.isPending) return
    haptic.select()
    resetOverrides.mutate(monthKey)
  })

  return (
    <>
      <View layout={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: 28, paddingBottom: 8 }}>
        <AppText fontWeight="semibold" fontSize={17} lineHeight={24} color={palette.inkBright} numberOfLines={1} iosRenderer="core-text">
          Monthly checklist
        </AppText>
        <AppText fontWeight="semibold" fontSize={13} lineHeight={20} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
          {`${paidCount} of ${rows.length} paid`}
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
        <View layout={{ height: 8, justifyContent: 'center', marginTop: 4 }}>
          <View layout={{ position: 'absolute', left: 0, right: 0, height: 8 }} style={{ background: palette.plateHi, cornerRadius: 4 }} />
          <EngravedBar
            widthPercent={rows.length > 0 ? (paidCount / rows.length) * 100 : 0}
            height={8}
            tone={rows.length > 0 && paidCount === rows.length ? 'gold' : 'ok'}
          />
        </View>
        <View layout={{ height: 1, marginTop: 12 }} style={{ background: palette.hairlineSoft }} />
        {rows.map((row, i) => (
          <View key={row.liability.id}>
            <ChecklistRowView
              row={row}
              formatRM={formatRM}
              payOpen={payOpenId === row.liability.id}
              onToggle={() => toggleRow(row)}
              onPay={() => onTogglePayRef.current(row.liability.id)}
            />
            {i !== rows.length - 1 || manualCount > 0 ? (
              <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />
            ) : null}
          </View>
        ))}
        {manualCount > 0 ? (
          <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40 }}>
            <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} iosRenderer="core-text">
              {`${manualCount} manual ${manualCount === 1 ? 'override' : 'overrides'}`}
            </AppText>
            <View layout={{ minHeight: 40, paddingHorizontal: 6, justifyContent: 'center' }} gestureRecognizers={[resetTap]}>
              <AppText fontWeight="semibold" fontSize={14} lineHeight={20} color={palette.gold} numberOfLines={1} iosRenderer="core-text">
                {resetOverrides.isPending ? 'Resetting...' : 'Reset'}
              </AppText>
            </View>
          </View>
        ) : null}
      </Plate>
    </>
  )
}
