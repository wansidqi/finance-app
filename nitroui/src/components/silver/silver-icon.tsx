import { memo } from "react";
import { SvgXml } from "nitro-ui-svg";
import { palette } from "../../constants/palette";
import { ICON_PATHS } from "./icon-paths";

/**
 * NitroUI glyph renderer for Ionicons names (no icon font in
 * nitro-ui-renderer). `name` is an Ionicons-style string so call sites keep
 * their mobile values; the glyphs themselves live in ./icon-paths.ts
 * (generated from the ionicons@7 npm SVGs — see that file's header).
 *
 * Color approach: Ionicons markup paints with stroke/fill="currentColor"
 * (or a default black fill on elements that omit them). We normalize
 * `currentColor` to #000000 and pass SvgXml `tintColor={color}`: the
 * nitro-ui-svg native view replaces every non-transparent pixel with the
 * tint (keeping alpha), so both stroke and fill glyphs render in `color`
 * with transparent interiors untouched. No per-icon color substitution of
 * the stroke value is needed beyond the currentColor normalization.
 *
 * Unknown names render a hollow circle placeholder.
 */
const VIEW_BOX = "0 0 512 512";

const PLACEHOLDER =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="#000000" stroke-width="2"/></svg>';

// Normalized full-document XML per name (color-independent thanks to
// tintColor, so it can be cached across renders/tints).
const xmlCache = new Map<string, string>();

function iconXml(name: string): string | undefined {
  const inner = ICON_PATHS[name];
  if (inner === undefined) return undefined;
  let xml = xmlCache.get(name);
  if (xml === undefined) {
    xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${VIEW_BOX}">${inner.replaceAll("currentColor", "#000000")}</svg>`;
    xmlCache.set(name, xml);
  }
  return xml;
}

export const SilverIcon = memo(function SilverIcon({ name, size = 18, color = palette.ink }: { name: string; size?: number; color?: string }) {
  return <SvgXml xml={iconXml(name) ?? PLACEHOLDER} tintColor={color} layout={{ width: size, height: size }} />;
});
