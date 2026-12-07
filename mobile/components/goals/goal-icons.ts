import { Ionicons } from "@expo/vector-icons";

type Glyph = keyof typeof Ionicons.glyphMap;

/** Icons offered when creating a goal. The first is the fallback. */
export const GOAL_ICONS: { icon: Glyph; label: string }[] = [
  { icon: "wallet-outline", label: "Savings" },
  { icon: "heart-outline", label: "Wedding" },
  { icon: "shield-checkmark-outline", label: "Emergency" },
  { icon: "car-outline", label: "Car" },
  { icon: "home-outline", label: "Home" },
  { icon: "airplane-outline", label: "Travel" },
  { icon: "moon-outline", label: "Hajj or umrah" },
  { icon: "school-outline", label: "Education" },
  { icon: "musical-notes-outline", label: "Leisure" },
  { icon: "gift-outline", label: "Gift" },
  { icon: "medkit-outline", label: "Health" },
  { icon: "phone-portrait-outline", label: "Gadget" },
];

export function goalGlyph(icon: string | null | undefined): Glyph {
  return icon && icon in Ionicons.glyphMap ? (icon as Glyph) : GOAL_ICONS[0].icon;
}
