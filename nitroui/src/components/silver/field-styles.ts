import type { ViewProps } from "nitro-ui-renderer";

type LayoutStyleProps = NonNullable<ViewProps["layout"]>;
import { palette } from "../../constants/palette";
import { fontSansMedium, fontSansRegular, fontSansSemiBold } from "../../theme/fonts";

/**
 * Shared field looks for form controls, so every sheet and modal reads the
 * same: rounded-2xl teal-outlined fields on a raised teal ground, light
 * verdigris for the selected state (gold is reserved for due/overdue).
 *
 * Port note: the mobile versions were uniwind class strings (labelClass,
 * fieldClass, boxClass, chipClass, chipTextClass, hintClass). With no
 * className transform wired, these are renderer prop fragments instead —
 * functions (not module constants) so they read the live palette at render
 * time. Spread onto Text/View:
 *   <Text {...fieldLabelText()}>{label}</Text>
 *   <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
 *
 * Mobile mapping (values verbatim):
 * - labelClass  -> fieldLabelText()   (semibold 13/16 inkSoft, marginBottom 6)
 * - fieldClass  -> fieldLayout() + fieldStyle() + fieldText()
 *                  (min-height 52, radius 16, verdigrisDeep border, groundHi
 *                  fill, paddingHorizontal 16; text regular 16/22 ink)
 * - boxClass    -> fieldBoxLayout() + fieldBoxStyle() (fieldClass box + row)
 * - chipClass   -> chipLayout() + chipStyle(selected)
 * - chipTextClass -> chipText(selected)
 * - hintClass   -> hintText()         (regular 12/16 inkSoft, marginTop 6)
 *
 * TextInput has no font/color props in the renderer, so fieldText() documents
 * the mobile text intent but cannot be applied to it (see money-input.tsx);
 * sheets wrap the native input in the field box, as AmountField does.
 */
export function fieldLabelText() {
  return { font: fontSansSemiBold, fontSize: 13, lineHeight: 16, color: palette.inkSoft, layout: { marginBottom: 6 } };
}

export function hintText() {
  return { font: fontSansRegular, fontSize: 12, lineHeight: 16, color: palette.inkSoft, layout: { marginTop: 6 } };
}

/** Error text under a control: ember, medium face, hint geometry. */
export function errorText() {
  return { font: fontSansMedium, fontSize: 12, lineHeight: 16, color: palette.ember, layout: { marginTop: 6 } };
}

/** Text part of mobile fieldClass (a plain text input's type). See note above. */
export function fieldText() {
  return { font: fontSansRegular, fontSize: 16, lineHeight: 22, color: palette.ink };
}

/** Box part of mobile fieldClass, for a bare input/control (no row layout). */
export function fieldLayout(): LayoutStyleProps {
  return { minHeight: 52, borderWidth: 1, paddingHorizontal: 16 };
}

export function fieldStyle() {
  return { background: palette.groundHi, borderColor: palette.verdigrisDeep, cornerRadius: 16 };
}

export function fieldBoxLayout(): LayoutStyleProps {
  return { minHeight: 52, flexDirection: "row", alignItems: "center", borderWidth: 1, paddingHorizontal: 16 };
}

export function fieldBoxStyle() {
  return { background: palette.groundHi, borderColor: palette.verdigrisDeep, cornerRadius: 16 };
}

/** Pill chip / segmented option. Pair with chipText(selected). */
export function chipLayout(): LayoutStyleProps {
  return { minHeight: 44, flex: 1, alignItems: "center", justifyContent: "center", borderWidth: 1, paddingHorizontal: 16 };
}

export function chipStyle(selected: boolean) {
  return {
    borderColor: selected ? palette.verdigrisLt : palette.verdigrisDeep,
    background: selected ? palette.verdigrisDeep : "transparent",
    cornerRadius: 999,
  };
}

export function chipText(selected: boolean) {
  return {
    font: selected ? fontSansSemiBold : fontSansRegular,
    fontSize: 14,
    lineHeight: 20,
    color: selected ? palette.inkBright : palette.ink,
    textAlign: "center" as const,
  };
}
