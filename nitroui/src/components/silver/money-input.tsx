import { forwardRef, useCallback, useEffect, useRef } from "react";
import { useStore } from "jotai";
import { TextInput, type TextInputProps, type TextInputRef } from "nitro-ui-renderer";
import {
  calculatorTargetAtom,
  clearCalculatorTargetIfCurrent,
  type CalculatorTargetSetter,
} from "../../state/calculator.state";
import { applyCentsEdit, displayMoney } from "./cents";

type Props = {
  /** Plain decimal string ("1500.00"), or "" when empty. Unformatted stored values like "1500" are fine too. */
  value: string;
  /** Receives a plain decimal string ("1500.00", "-12.34"), or "" when cleared. */
  onChangeText: (value: string) => void;
  /** Lets "-" toggle the sign, for entries like withdrawals. */
  allowNegative?: boolean;
  placeholder?: string;
  /** Uncontrolled-input equivalent of RN `editable`: ends interaction and rejects every edit. */
  editable?: boolean;
  layout?: import("nitro-ui-renderer").ViewProps["layout"];
  style?: TextInputProps["style"];
  /** Accepted for mobile API parity; ignored until nitrowind is wired. */
  className?: string;
  /** Accepted for API parity; the renderer TextInput has no a11y props. */
  accessibilityLabel?: string;
  /** Accepted for API parity; the renderer TextInput has no placeholder-color prop. */
  placeholderTextColor?: string;
  /** Accepted for API parity; the renderer TextInput has no selection-color prop. */
  selectionColor?: string;
};

/**
 * A drop-in text input for Ringgit amounts with cents-first entry: digits fill
 * from the right (100 → 1.00, 100000 → 1,000.00), like banking apps, so the
 * user never types a decimal point.
 *
 * NitroUI TextInput is UNCONTROLLED (defaultValue + native text state), so the
 * cents behaviour is rebuilt around its edit callbacks:
 * - `onBeforeTextChange(edit)` transforms every proposed edit synchronously:
 *   the proposed text's digits are read as cents (applyCentsEdit) and the
 *   grouped display form (displayMoney) is returned as the accepted text.
 *   Appending a digit therefore shifts the amount left, backspace shifts it
 *   right, and "-" toggles the sign when allowNegative — identical semantics
 *   to the RN onChangeText version, where the parent re-rendered the display.
 * - `onTextChanged({text})` commits the plain decimal string to the parent
 *   via onChangeText(applyCentsEdit(text)).
 * - External `value` changes (form reset, prefill) are pushed into the field
 *   with ref.setText(displayMoney(value)) when they differ from what the
 *   field already shows; changes echoing the user's own typing are recognised
 *   via `lastShown` and skipped, so the caret is never reset mid-edit.
 *
 * Gaps vs RN TextInput: no fontSize/fontFamily/color/placeholder-color/
 * selection-color props exist on the renderer TextInput (system defaults
 * apply), and there is no keyboardType — the platform keyboard is whatever
 * the native field chooses. Props for those are accepted above and ignored.
 * The forwarded ref is the native TextInputRef (setText/focus/blur/text...),
 * not an RN TextInput ref.
 */
export const MoneyInput = forwardRef<TextInputRef, Props>(function MoneyInput(
  { value, onChangeText, allowNegative = false, placeholder, editable = true, layout, style, className, accessibilityLabel, placeholderTextColor, selectionColor },
  ref,
) {
  void className;
  void accessibilityLabel;
  void placeholderTextColor;
  void selectionColor;

  const innerRef = useRef<TextInputRef | null>(null);
  // The display text we believe the field currently shows. Updated on every
  // accepted edit (onBeforeTextChange) and commit (onTextChanged), so the
  // value-sync effect can tell "parent echoes my typing" from "parent reset".
  const lastShownRef = useRef(displayMoney(value));
  // The renderer TextInput has no onFocus/onBlur, so editing is the signal that
  // this field is the calculator's active target. The setter's identity is stable
  // per field instance and forwards to the latest onChangeText; registering it
  // does not change cents-first typing semantics at all.
  const store = useStore();
  const onChangeTextRef = useRef(onChangeText);
  onChangeTextRef.current = onChangeText;
  const targetSetterRef = useRef<CalculatorTargetSetter | null>(null);
  if (targetSetterRef.current === null) {
    targetSetterRef.current = (amount: string) => onChangeTextRef.current(amount);
  }
  const registerCalculatorTarget = () => {
    // Never call store.set from onBeforeTextChange: that callback runs inside
    // the native text-edit mutation, where a synchronous React re-render (the
    // root-level calculator overlay subscribes to this atom) can blank/crash
    // the renderer. onTextChanged fires after the edit commits instead.
    if (store.get(calculatorTargetAtom) !== targetSetterRef.current) {
      store.set(calculatorTargetAtom, targetSetterRef.current);
    }
  };

  useEffect(
    () => () => {
      if (targetSetterRef.current) clearCalculatorTargetIfCurrent(store, targetSetterRef.current);
    },
    [store],
  );

  const setRefs = useCallback(
    (node: TextInputRef | null) => {
      innerRef.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) (ref as { current: TextInputRef | null }).current = node;
    },
    [ref],
  );

  // External value resets/prefills: push into the uncontrolled field.
  useEffect(() => {
    const next = displayMoney(value);
    if (next === lastShownRef.current) return;
    lastShownRef.current = next;
    const input = innerRef.current;
    if (input && input.text !== next) input.setText(next);
  }, [value]);

  return (
    <TextInput
      ref={setRefs}
      defaultValue={displayMoney(value)}
      placeholder={placeholder}
      isUserInteractionEnabled={editable}
      layout={layout}
      style={style}
      onBeforeTextChange={(edit) => {
        if (!editable) return edit.text;
        const shown = displayMoney(applyCentsEdit(edit.proposedText, allowNegative));
        lastShownRef.current = shown;
        return shown;
      }}
      onTextChanged={(change) => {
        registerCalculatorTarget();
        lastShownRef.current = change.text;
        onChangeText(applyCentsEdit(change.text, allowNegative));
      }}
    />
  );
});
