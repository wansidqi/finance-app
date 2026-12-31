import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtomValue, useSetAtom, useStore } from 'jotai';
import { TapGestureRecognizer, View, useSafeAreaInsets } from 'nitro-ui-renderer';
import { Clipboard } from 'nitro-ui-clipboard';
import { haptic } from '../../constants/motion';
import { palette } from '../../constants/palette';
import {
  calculatorHasTargetAtom,
  calculatorOpenAtom,
  calculatorTargetAtom,
} from '../../state/calculator.state';
import { sheetOpenCountAtom, useBackInterceptor } from '../silver/sheet-host';
import { AppText } from '../silver/app-text';
import { Plate } from '../silver/plate';
import { SilverIcon } from '../silver/silver-icon';

type Operator = '+' | '-' | '×' | '÷';

type CalcAction =
  | { type: 'digit'; value: string }
  | { type: 'decimal' }
  | { type: 'operator'; op: Operator }
  | { type: 'equals' }
  | { type: 'clear' }
  | { type: 'backspace' }
  | { type: 'sign' }
  | { type: 'percent' };

type CalcState = {
  /** Raw plain-decimal entry or result (no grouping), or "Error". */
  display: string;
  /** Expression preview shown above the display. */
  expression: string;
  stored: number | null;
  operator: Operator | null;
  /** Next digit starts a fresh operand rather than extending `display`. */
  waiting: boolean;
  justEvaluated: boolean;
  error: boolean;
};

const INITIAL: CalcState = {
  display: '0',
  expression: '',
  stored: null,
  operator: null,
  waiting: false,
  justEvaluated: false,
  error: false,
};

const MAX_ENTRY_DIGITS = 12;
const FAB_SIZE = 52;
/** Dock bar height (64) + breathing room above it. */
const DOCK_CLEARANCE = 64 + 14;
const KEY_HEIGHT = 46;

/** Rounds away binary-float noise and caps to 6 decimals / 12 significant digits. */
function formatResult(value: number): string {
  if (!Number.isFinite(value)) return 'Error';
  const rounded = Number(value.toPrecision(12));
  if (Math.abs(rounded) >= 1e12) return 'Error';
  return String(Number(rounded.toFixed(6)));
}

function compute(left: number, op: Operator, right: number): string {
  switch (op) {
    case '+':
      return formatResult(left + right);
    case '-':
      return formatResult(left - right);
    case '×':
      return formatResult(left * right);
    case '÷':
      return right === 0 ? 'Error' : formatResult(left / right);
  }
}

function errorState(reason: string): CalcState {
  return { ...INITIAL, display: 'Error', expression: reason, error: true };
}

/** Pure four-function reducer: no eval(), standard ×/÷ precedence via chaining. */
function calcReducer(state: CalcState, action: CalcAction): CalcState {
  switch (action.type) {
    case 'digit': {
      const d = action.value;
      if (state.error || state.justEvaluated) return { ...INITIAL, display: d };
      if (state.waiting) return { ...state, display: d, waiting: false };
      if (state.display === '0') return { ...state, display: d };
      if (state.display === '-0') return { ...state, display: `-${d}` };
      if (state.display.replace(/\D/g, '').length >= MAX_ENTRY_DIGITS) return state;
      return { ...state, display: state.display + d };
    }
    case 'decimal': {
      if (state.error || state.justEvaluated) return { ...INITIAL, display: '0.' };
      if (state.waiting) return { ...state, display: '0.', waiting: false };
      if (state.display.includes('.')) return state;
      return { ...state, display: `${state.display}.` };
    }
    case 'operator': {
      if (state.error) return state;
      const current = Number(state.display);
      if (!Number.isFinite(current)) return state;
      // Repeated operator presses replace the pending operator.
      if (state.operator !== null && state.waiting) {
        return {
          ...state,
          operator: action.op,
          expression: `${formatResult(state.stored ?? current)} ${action.op}`,
        };
      }
      if (state.stored !== null && state.operator !== null) {
        const result = compute(state.stored, state.operator, current);
        if (result === 'Error') {
          return errorState(state.operator === '÷' && current === 0 ? 'Cannot divide by zero' : 'Out of range');
        }
        return {
          display: result,
          expression: `${result} ${action.op}`,
          stored: Number(result),
          operator: action.op,
          waiting: true,
          justEvaluated: false,
          error: false,
        };
      }
      return {
        ...state,
        stored: current,
        operator: action.op,
        waiting: true,
        justEvaluated: false,
        expression: `${formatResult(current)} ${action.op}`,
      };
    }
    case 'equals': {
      if (state.error) return state;
      const operand = Number(state.display);
      if (!Number.isFinite(operand)) return state;
      if (state.stored === null || state.operator === null) {
        return { ...state, expression: state.display === '0' ? '' : `${formatResult(operand)} =`, justEvaluated: true, waiting: true };
      }
      const result = compute(state.stored, state.operator, operand);
      const prefix = `${formatResult(state.stored)} ${state.operator} ${formatResult(operand)} =`;
      if (result === 'Error') {
        return errorState(state.operator === '÷' && operand === 0 ? 'Cannot divide by zero' : 'Out of range');
      }
      return {
        display: result,
        expression: prefix,
        stored: null,
        operator: null,
        waiting: true,
        justEvaluated: true,
        error: false,
      };
    }
    case 'clear':
      return INITIAL;
    case 'backspace': {
      if (state.error || state.justEvaluated) return INITIAL;
      if (state.waiting) {
        // Drop the pending operator, keeping the displayed operand editable.
        return { ...state, stored: null, operator: null, waiting: false, expression: '' };
      }
      const next = state.display.slice(0, -1);
      return { ...state, display: next === '' || next === '-' ? '0' : next };
    }
    case 'sign': {
      if (state.error) return state;
      if (state.display === '0' || state.display === '0.') return state;
      return {
        ...state,
        display: state.display.startsWith('-') ? state.display.slice(1) : `-${state.display}`,
        waiting: false,
      };
    }
    case 'percent': {
      if (state.error) return state;
      const result = formatResult(Number(state.display) / 100);
      return { ...state, display: result === 'Error' ? '0' : result, waiting: false, justEvaluated: false };
    }
  }
}

/** Thousands grouping for display only; the stored/returned value stays a plain decimal string. */
function formatDisplay(raw: string): string {
  if (raw === 'Error') return 'Error';
  const negative = raw.startsWith('-');
  const body = negative ? raw.slice(1) : raw;
  const [whole, frac] = body.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const text = frac === undefined ? grouped : `${grouped}.${frac}`;
  return negative ? `-${text}` : text;
}

type KeyTone = 'digit' | 'operator' | 'utility' | 'equals';
type KeyDef = { label: string; action: CalcAction; tone: KeyTone };

const KEY_ROWS: ReadonlyArray<ReadonlyArray<KeyDef>> = [
  [
    { label: 'C', action: { type: 'clear' }, tone: 'utility' },
    { label: '⌫', action: { type: 'backspace' }, tone: 'utility' },
    { label: '±', action: { type: 'sign' }, tone: 'utility' },
    { label: '÷', action: { type: 'operator', op: '÷' }, tone: 'operator' },
  ],
  [
    { label: '7', action: { type: 'digit', value: '7' }, tone: 'digit' },
    { label: '8', action: { type: 'digit', value: '8' }, tone: 'digit' },
    { label: '9', action: { type: 'digit', value: '9' }, tone: 'digit' },
    { label: '×', action: { type: 'operator', op: '×' }, tone: 'operator' },
  ],
  [
    { label: '4', action: { type: 'digit', value: '4' }, tone: 'digit' },
    { label: '5', action: { type: 'digit', value: '5' }, tone: 'digit' },
    { label: '6', action: { type: 'digit', value: '6' }, tone: 'digit' },
    { label: '−', action: { type: 'operator', op: '-' }, tone: 'operator' },
  ],
  [
    { label: '1', action: { type: 'digit', value: '1' }, tone: 'digit' },
    { label: '2', action: { type: 'digit', value: '2' }, tone: 'digit' },
    { label: '3', action: { type: 'digit', value: '3' }, tone: 'digit' },
    { label: '+', action: { type: 'operator', op: '+' }, tone: 'operator' },
  ],
  [
    { label: '%', action: { type: 'percent' }, tone: 'utility' },
    { label: '0', action: { type: 'digit', value: '0' }, tone: 'digit' },
    { label: '.', action: { type: 'decimal' }, tone: 'digit' },
    { label: '=', action: { type: 'equals' }, tone: 'equals' },
  ],
];

function keyColors(tone: KeyTone): { background: string; borderColor: string; ink: string } {
  switch (tone) {
    case 'equals':
      return { background: palette.gold, borderColor: palette.gold, ink: palette.ground };
    case 'operator':
      return { background: palette.verdigrisDeep, borderColor: palette.verdigris, ink: palette.inkBright };
    case 'utility':
      return { background: palette.ground, borderColor: palette.hairlineSoft, ink: palette.inkSoft };
    case 'digit':
      return { background: palette.groundHi, borderColor: palette.hairlineSoft, ink: palette.inkBright };
  }
}

function CalcKey({ def, onPress }: { def: KeyDef; onPress: () => void }) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      haptic.select();
      latest.current();
    };
    return recognizer;
  }, []);
  const { ink, ...style } = keyColors(def.tone);
  return (
    <View
      layout={{ flex: 1, height: KEY_HEIGHT, alignItems: 'center', justifyContent: 'center', borderWidth: 1 }}
      style={{ ...style, cornerRadius: 14 }}
      gestureRecognizers={[tap]}
    >
      <AppText
        fontWeight={def.tone === 'equals' ? 'bold' : 'semibold'}
        fontSize={def.tone === 'utility' ? 16 : 20}
        lineHeight={26}
        color={ink}
        numberOfLines={1}
      >
        {def.label}
      </AppText>
    </View>
  );
}

function ActionButton({
  label,
  tone,
  disabled,
  onPress,
}: {
  label: string;
  tone: 'apply' | 'copy';
  disabled?: boolean;
  onPress: () => void;
}) {
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (latest.current.disabled) return;
      haptic.select();
      latest.current.onPress();
    };
    return recognizer;
  }, []);
  const background = tone === 'apply' ? palette.gold : palette.verdigrisDeep;
  return (
    <View
      isUserInteractionEnabled={!disabled}
      layout={{
        flex: 1,
        minHeight: 44,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        paddingHorizontal: 10,
      }}
      style={{ background, borderColor: tone === 'apply' ? palette.gold : palette.verdigris, cornerRadius: 14, opacity: disabled ? 0.4 : 1 }}
      gestureRecognizers={[tap]}
    >
      <AppText
        fontWeight="semibold"
        fontSize={14}
        lineHeight={20}
        color={tone === 'apply' ? palette.ground : palette.inkBright}
        numberOfLines={1}
      >
        {label}
      </AppText>
    </View>
  );
}

/**
 * Global floating calculator available on every screen. Mounted last in App's
 * root so its scrim and panel paint above all navigation and sheet content.
 *
 * The FAB sits above the Dock (64pt) plus the bottom safe-area inset, and hides
 * whenever a sheet is open (`sheetOpenCount > 0`), the sign-in gate or splash is
 * showing, or the calculator itself is open — so it never covers sheet footers
 * or the Dock. The panel uses the sheet-host back-interceptor registry for
 * Android hardware Back, and a tappable scrim for dismissal.
 *
 * Results are copied with nitro-ui-clipboard or applied as a plain decimal
 * string to the last edited MoneyInput via `calculatorTargetAtom`.
 */
export function CalculatorOverlay({ active }: { active: boolean }) {
  const insets = useSafeAreaInsets();
  const store = useStore();
  const open = useAtomValue(calculatorOpenAtom);
  const setOpenAtom = useSetAtom(calculatorOpenAtom);
  const sheetOpenCount = useAtomValue(sheetOpenCountAtom);
  const hasTarget = useAtomValue(calculatorHasTargetAtom);
  const [calc, setCalc] = useState<CalcState>(INITIAL);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = useCallback(() => setOpenAtom(false), [setOpenAtom]);
  useBackInterceptor(open && active, close);

  useEffect(() => {
    if (!active && open) setOpenAtom(false);
  }, [active, open, setOpenAtom]);

  useEffect(() => {
    if (open) {
      setCalc(INITIAL);
      setCopied(false);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    };
  }, []);

  const resultText = calc.display;
  const validResult = !calc.error && Number.isFinite(Number(resultText));
  const latestResult = useRef({ resultText, validResult });
  latestResult.current = { resultText, validResult };

  const handleAction = useCallback((action: CalcAction) => {
    setCalc((prev) => calcReducer(prev, action));
  }, []);

  const handleCopy = useCallback(() => {
    const { resultText: value, validResult: valid } = latestResult.current;
    if (!valid) return;
    try {
      Clipboard.setString(value);
      haptic.success();
      setCopied(true);
      if (copyTimer.current) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      haptic.error();
    }
  }, []);

  const handleApply = useCallback(() => {
    const { resultText: value, validResult: valid } = latestResult.current;
    if (!valid) return;
    const setter = store.get(calculatorTargetAtom);
    if (!setter) return;
    setter(value);
    haptic.success();
    setOpenAtom(false);
  }, [setOpenAtom, store]);

  // Latest callbacks for recognizers created once (renderer gesture pattern).
  const fabRef = useRef(() => setOpenAtom(true));
  fabRef.current = () => setOpenAtom(true);
  const closeRef = useRef(close);
  closeRef.current = close;

  const fabTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      haptic.select();
      fabRef.current();
    };
    return recognizer;
  }, []);

  const scrimTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => closeRef.current();
    return recognizer;
  }, []);

  const closeTap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      haptic.select();
      closeRef.current();
    };
    return recognizer;
  }, []);

  if (!active) return null;

  return (
    <>
      {!open && sheetOpenCount === 0 ? (
        <View
          layout={{
            position: 'absolute',
            right: 16,
            bottom: insets.bottom + DOCK_CLEARANCE,
            width: FAB_SIZE,
            height: FAB_SIZE,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 2,
          }}
          style={{
            background: palette.gold,
            borderColor: palette.ground,
            cornerRadius: FAB_SIZE / 2,
            boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 10, color: 'rgba(0,0,0,0.45)' }],
          }}
          gestureRecognizers={[fabTap]}
        >
          <SilverIcon name="calculator-outline" size={24} color={palette.ground} />
        </View>
      ) : null}
      {open ? (
        <View layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          {/* Only views with recognizers are hit in this renderer: the scrim
              catches taps outside the card and dismisses the overlay. */}
          <View
            layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
            style={{ background: palette.scrim }}
            gestureRecognizers={[scrimTap]}
          />
          <View
            layout={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 20,
              paddingTop: insets.top + 16,
              paddingBottom: insets.bottom + 16,
            }}
          >
            <Plate radius={24} layout={{ width: 320, maxWidth: '100%' }}>
              <View layout={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <AppText fontWeight="semibold" fontSize={16} lineHeight={22} color={palette.inkBright} numberOfLines={1}>
                  Calculator
                </AppText>
                <View
                  layout={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
                  style={{ cornerRadius: 16 }}
                  gestureRecognizers={[closeTap]}
                >
                  <SilverIcon name="close" size={16} color={palette.inkSoft} />
                </View>
              </View>

              <View
                layout={{
                  borderWidth: 1,
                  minHeight: 72,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  marginBottom: 10,
                  justifyContent: 'flex-end',
                  overflow: 'hidden',
                }}
                style={{ background: palette.ground, borderColor: palette.hairlineSoft, cornerRadius: 14 }}
              >
                <AppText fontSize={12} lineHeight={16} color={palette.inkSoft} numberOfLines={1} layout={{ marginBottom: 2 }}>
                  {calc.expression || ' '}
                </AppText>
                <AppText
                  fontWeight="semibold"
                  fontSize={28}
                  lineHeight={34}
                  color={calc.error ? palette.ember : palette.inkBright}
                  numberOfLines={1}
                >
                  {formatDisplay(resultText)}
                </AppText>
              </View>

              <View layout={{ gap: 7 }}>
                {KEY_ROWS.map((row, rowIndex) => (
                  <View key={rowIndex} layout={{ flexDirection: 'row', gap: 7 }}>
                    {row.map((def) => (
                      <CalcKey key={def.label} def={def} onPress={() => handleAction(def.action)} />
                    ))}
                  </View>
                ))}
              </View>

              <View layout={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                {hasTarget ? (
                  <ActionButton label="Apply" tone="apply" disabled={!validResult} onPress={handleApply} />
                ) : null}
                <ActionButton label={copied ? 'Copied' : 'Copy'} tone="copy" disabled={!validResult} onPress={handleCopy} />
              </View>
            </Plate>
          </View>
        </View>
      ) : null}
    </>
  );
}
