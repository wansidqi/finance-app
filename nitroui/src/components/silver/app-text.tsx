import { Text, type FontWeight, type TextProps } from "nitro-ui-renderer";
import {
  fontSansBold,
  fontSansMedium,
  fontSansRegular,
  fontSansSemiBold,
} from "../../theme/fonts";

/**
 * Bundled face for each `fontWeight`, following the face-per-weight model in
 * `src/theme/fonts.ts`: the picked `.ttf` bakes in the weight, so the system
 * `fontWeight` is dropped when a face is supplied.
 */
const faceForWeight: Record<FontWeight, TextProps["font"]> = {
  regular: fontSansRegular,
  medium: fontSansMedium,
  semibold: fontSansSemiBold,
  bold: fontSansBold,
};

/** {@link AppText} props: every renderer `Text` prop, unchanged. */
export type AppTextProps = TextProps;

/**
 * Themed wrapper around the renderer's `Text`, accepting the same props.
 *
 * Unless an explicit `font` prop is given, the bundled face is chosen from
 * `fontWeight` (default `regular`):
 *
 * | `fontWeight` | Face            |
 * | ------------ | --------------- |
 * | `regular`    | `fontSansRegular`  |
 * | `medium`     | `fontSansMedium`   |
 * | `semibold`   | `fontSansSemiBold` |
 * | `bold`       | `fontSansBold`     |
 *
 * An explicit `font` (e.g. `fontDisplay` for display headings) always wins,
 * and `fontWeight` is then dropped either way: with a custom face the weight
 * is baked into the face choice and extra system weight only applies to the
 * system font (see `src/theme/fonts.ts`). All other props (`fontSize`,
 * `lineHeight`, `color`, `numberOfLines`, `iosRenderer`, `layout`, `style`,
 * gestures, children/`text`, …) pass through unchanged.
 */
export function AppText(props: AppTextProps) {
  const { font, fontWeight, ...rest } = props;
  return <Text {...rest} font={font ?? faceForWeight[fontWeight ?? "regular"]} />;
}
