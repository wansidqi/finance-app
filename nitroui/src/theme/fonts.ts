import type { FontAsset } from 'nitro-ui-renderer'

import fontSansRegularTtf from '../assets/fonts/PlusJakartaSans_400Regular.ttf'
import fontSansMediumTtf from '../assets/fonts/PlusJakartaSans_500Medium.ttf'
import fontSansSemiBoldTtf from '../assets/fonts/PlusJakartaSans_600SemiBold.ttf'
import fontSansBoldTtf from '../assets/fonts/PlusJakartaSans_700Bold.ttf'
import fontDisplayTtf from '../assets/fonts/Sora_600SemiBold.ttf'

/**
 * Bundled font faces (copied from @expo-google-fonts in mobile/).
 *
 * Face-per-weight model: each export is one exact face file, and Text's
 * `font` prop picks that face verbatim. `fontWeight` only affects the
 * SYSTEM font, so when a custom face is supplied the intended weight is
 * baked into the face choice — drop `fontWeight` and pick by intended
 * weight instead: regular -> fontSansRegular, medium -> fontSansMedium,
 * semibold/bold -> fontSansSemiBold (fontSansBold is available where a
 * true bold face is wanted), display headings -> fontDisplay (Sora
 * SemiBold). `font` is compatible with `iosRenderer="core-text"` and
 * `numberOfLines` (see the VaultScreen title precedent).
 *
 * Usage:
 *   <Text font={fontSansSemiBold} fontSize={15}>…</Text>
 *   <Text font={fontDisplay} fontSize={26}>…</Text>
 *
 * `AppText` (`src/components/silver/app-text.tsx`) is the themed Text
 * wrapper: it takes the renderer's Text props unchanged and, unless an
 * explicit `font` is passed, maps `fontWeight` to a bundled face here
 * (regular -> fontSansRegular, medium -> fontSansMedium,
 * semibold -> fontSansSemiBold, bold -> fontSansBold).
 *
 * TODO (incremental rollout): bundled fonts are applied only to silver
 * primitives (buttons, switch rows, dropdowns, field labels, screen
 * titles) and to screen main titles / section headers / hero amounts.
 * Body and row texts across screens and the remaining silver components
 * still render in the system font. Full retrofit: migrate every remaining
 * Text instance in screens to `AppText` (silver primitives may keep direct
 * `font=` props where they already pin their faces).
 */
export const fontSansRegular: FontAsset = fontSansRegularTtf
export const fontSansMedium: FontAsset = fontSansMediumTtf
export const fontSansSemiBold: FontAsset = fontSansSemiBoldTtf
export const fontSansBold: FontAsset = fontSansBoldTtf
/** Sora SemiBold — display/heading face. */
export const fontDisplay: FontAsset = fontDisplayTtf
