import { memo, useMemo } from "react";
import { View } from "nitro-ui-renderer";
import { SvgXml } from "nitro-ui-svg";
import { palette } from "../../constants/palette";

type Props = {
  /** Limit the marbled area to this height from the top. Omit to cover the whole screen. */
  height?: number;
  /** 0..1 multiplier for vein strength. Keep low behind dense content. */
  strength?: number;
};

// Branching gold cracks, authored once in a 360x440 box. Main veins first,
// then fine branches. Strokes only: no fills, no glow. (Verbatim path data
// from the Expo original.)
const MAIN = [
  "M-10 70 C 40 60, 70 110, 120 100 S 190 40, 230 70 S 300 130, 370 96",
  "M120 100 C 135 150, 120 190, 160 228 S 210 300, 196 360 S 230 420, 250 450",
  "M230 70 C 250 30, 280 20, 300 -10",
  "M160 228 C 110 240, 70 280, 20 270 S -10 300, -20 330",
];
const FINE = [
  "M40 62 C 46 40, 36 22, 44 0",
  "M120 100 C 100 120, 96 148, 70 160",
  "M190 54 C 200 36, 214 30, 226 8",
  "M300 118 C 312 150, 338 160, 356 190",
  "M196 330 C 224 322, 250 330, 272 312",
  "M160 228 C 176 214, 200 214, 214 192",
  "M70 160 C 50 170, 40 190, 22 196",
  "M120 100 C 150 84, 150 62, 176 56",
  "M96 240 C 90 262, 96 284, 86 304",
  // Lower half, so the cracks run the length of the screen.
  "M250 450 C 272 480, 262 508, 290 530",
  "M300 560 C 280 580, 284 604, 262 622",
  "M180 640 C 160 660, 164 690, 140 706",
  "M110 760 C 132 774, 130 796, 156 806",
  "M300 700 C 322 716, 318 744, 344 758",
];
// Second set of main veins in the lower half of the screen (viewBox y 440-900).
const LOWER = [
  "M-10 470 C 50 500, 90 470, 140 520 S 220 560, 262 600 S 330 660, 372 640",
  "M140 520 C 120 570, 150 610, 120 660 S 70 730, 96 790 S 130 850, 120 910",
  "M262 600 C 290 650, 276 700, 310 740 S 350 800, 340 860",
  "M-10 700 C 30 690, 60 720, 96 700",
];

/**
 * The kintsugi ground: soft marbled teal light and a few thin gold veins.
 * Purely decorative. Sits behind all content.
 *
 * Port note: react-native-svg becomes one nitro-ui-svg `SvgXml` view built
 * from the same markup (radial marble gradients + vein paths); `slice`
 * preserveAspectRatio maps to contentFit="cover".
 */
const xmlCache = new Map<string, string>();

function buildVeinsXml(strength: number): string {
  const key = `${strength}|${palette.gold}|${palette.goldDeep}|${palette.verdigris}|${palette.verdigrisLt}`;
  const cached = xmlCache.get(key);
  if (cached !== undefined) return cached;
  const ellipses = [
    `<ellipse cx="250" cy="60" rx="190" ry="140" fill="url(#marbleA)"/>`,
    `<ellipse cx="60" cy="250" rx="170" ry="150" fill="url(#marbleB)"/>`,
    `<ellipse cx="290" cy="620" rx="170" ry="150" fill="url(#marbleA)"/>`,
    `<ellipse cx="40" cy="800" rx="170" ry="150" fill="url(#marbleB)"/>`,
  ].join("");
  const main = [...MAIN, ...LOWER]
    .map((d) => `<path d="${d}" fill="none" stroke="${palette.gold}" stroke-width="1.4" stroke-linecap="round" opacity="${0.5 * strength}"/>`)
    .join("");
  const fine = FINE.map(
    (d) => `<path d="${d}" fill="none" stroke="${palette.goldDeep}" stroke-width="0.8" stroke-linecap="round" opacity="${0.55 * strength}"/>`,
  ).join("");
  const xml =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 900" preserveAspectRatio="xMidYMin slice">` +
    `<defs>` +
    `<radialGradient id="marbleA" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${palette.verdigrisLt}" stop-opacity="${0.22 * strength}"/><stop offset="1" stop-color="${palette.verdigrisLt}" stop-opacity="0"/></radialGradient>` +
    `<radialGradient id="marbleB" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="${palette.verdigris}" stop-opacity="${0.28 * strength}"/><stop offset="1" stop-color="${palette.verdigris}" stop-opacity="0"/></radialGradient>` +
    `</defs>${ellipses}${main}${fine}</svg>`;
  if (xmlCache.size >= 32) xmlCache.clear();
  xmlCache.set(key, xml);
  return xml;
}

export const Veins = memo(function Veins({ height, strength = 1 }: Props) {
  // palette is the live mutable object; screens remount on theme change, and
  // the cache key includes the palette values so theme changes get new colors.
  const xml = useMemo(
    () => buildVeinsXml(strength),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [strength, palette.gold, palette.goldDeep, palette.verdigris, palette.verdigrisLt],
  );

  return (
    <View
      isUserInteractionEnabled={false}
      layout={
        height != null
          ? { position: "absolute", top: 0, left: 0, right: 0, height }
          : { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }
      }
    >
      <SvgXml xml={xml} contentFit="cover" layout={{ width: "100%", height: "100%" }} />
    </View>
  );
});
