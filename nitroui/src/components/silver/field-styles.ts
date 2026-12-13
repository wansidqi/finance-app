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
 * fieldClass, ...). With no className transform wired, these are renderer
 * prop fragments instead — functions (not module constants) so they read the
 * live palette at render time. Spread onto Text/View:
 *   <Text {...fieldLabelText()}>{label}</Text>
 *   <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
 * TextInput has no font/color props in the renderer, so fieldText() documents
 * the mobile intent but cannot be applied to it (see money-input.tsx).
 */
export function fieldLabelText() {
  return { font: fontSansMedium, fontSize: 13, lineHeight: 16, color: palette.inkSoft, layout: { marginBottom: 6 } };
}

export function hintText() {
  return { font: fontSansRegular, fontSize: 12, lineHeight: 16, color: palette.inkSoft, layout: { marginTop: 6 } };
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
