import { atom, type useStore } from 'jotai'

/** Jotai store handle (jotai does not re-export the `Store` type from its root). */
type CalculatorStore = ReturnType<typeof useStore>

/**
 * Plain-decimal setter registered by the last edited MoneyInput, e.g.
 * `(value: string) => setAmount(value)`. Held in a Jotai atom as a live
 * function reference — never serialized or persisted — so the calculator
 * overlay can push a result straight into that field's uncontrolled native
 * input via MoneyInput's existing value-sync effect.
 */
export type CalculatorTargetSetter = (value: string) => void

/** Whether the global floating calculator overlay is open. */
export const calculatorOpenAtom = atom(false)

/** Active target setter, or null when no MoneyInput has been edited. */
export const calculatorTargetAtom = atom<CalculatorTargetSetter | null>(null)

/** Derived boolean so the overlay only re-renders on null ↔ target changes, not every keystroke. */
export const calculatorHasTargetAtom = atom((get) => get(calculatorTargetAtom) !== null)

/**
 * Clear `setter` only when it is still the active target. MoneyInput calls this
 * on unmount; without the identity check, an older field going away could wipe
 * the target of a newer field that was edited afterwards.
 */
export function clearCalculatorTargetIfCurrent(store: CalculatorStore, setter: CalculatorTargetSetter): void {
  if (store.get(calculatorTargetAtom) === setter) store.set(calculatorTargetAtom, null)
}
