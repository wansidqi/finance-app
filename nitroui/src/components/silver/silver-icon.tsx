import { SvgXml } from "nitro-ui-svg";
import { palette } from "../../constants/palette";

/**
 * NitroUI glyph stand-in for Ionicons (no icon font in nitro-ui-renderer).
 * Only the few stroke glyphs the foundational primitives need are mapped;
 * any other name renders a hollow circle placeholder. `name` stays an
 * Ionicons-style string so call sites keep their mobile values; a real
 * icon system (SF Symbols / Material / bundled SVGs) replaces this map later.
 */
const GLYPHS: Record<string, string> = {
  // Stroke paths on a 24x24 grid, stroke="#000" fill="none"; tintColor recolors.
  "chevron-back":
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M15 5 L8 12 L15 19" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  "chevron-down":
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M5 9 L12 16 L19 9" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  "chevron-up":
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M5 15 L12 8 L19 15" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  add: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 5 V19 M5 12 H19" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round"/></svg>',
  close:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M6 6 L18 18 M18 6 L6 18" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round"/></svg>',
  checkmark:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M5 13 L10 18 L19 7" fill="none" stroke="#000000" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  "pencil-outline":
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 20 L5 16 L16.5 4.5 a2.1 2.1 0 0 1 3 3 L8 19 Z M14.5 6.5 L17.5 9.5" fill="none" stroke="#000000" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

const PLACEHOLDER =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="#000000" stroke-width="2"/></svg>';

export function SilverIcon({ name, size = 18, color = palette.ink }: { name: string; size?: number; color?: string }) {
  return <SvgXml xml={GLYPHS[name] ?? PLACEHOLDER} tintColor={color} layout={{ width: size, height: size }} />;
}
