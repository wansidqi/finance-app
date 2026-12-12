import type { FontAsset } from 'nitro-ui-renderer'

import fontSansRegularTtf from '../assets/fonts/PlusJakartaSans_400Regular.ttf'
import fontSansMediumTtf from '../assets/fonts/PlusJakartaSans_500Medium.ttf'
import fontSansSemiBoldTtf from '../assets/fonts/PlusJakartaSans_600SemiBold.ttf'
import fontSansBoldTtf from '../assets/fonts/PlusJakartaSans_700Bold.ttf'
import fontDisplayTtf from '../assets/fonts/Sora_600SemiBold.ttf'

/**
 * Bundled font faces (copied from @expo-google-fonts in mobile/).
 *
 * Usage: pass one as the `font` prop of `Text` from nitro-ui-renderer —
 * the .ttf/.otf import resolves to a `FontAsset` (see renderer's
 * assets.d.ts). The font file determines the weight, so prefer the face
 * matching the intended weight over `fontWeight` when supplying a font:
 *
 *   <Text font={fontSansSemiBold} fontSize={15}>…</Text>
 *   <Text font={fontDisplay} fontSize={26}>…</Text>
 */
export const fontSansRegular: FontAsset = fontSansRegularTtf
export const fontSansMedium: FontAsset = fontSansMediumTtf
export const fontSansSemiBold: FontAsset = fontSansSemiBoldTtf
export const fontSansBold: FontAsset = fontSansBoldTtf
/** Sora SemiBold — display/heading face. */
export const fontDisplay: FontAsset = fontDisplayTtf
