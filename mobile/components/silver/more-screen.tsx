import { Plate } from "@/components/silver/plate";
import { DOCK_CLEARANCE, ScreenFrame } from "@/components/silver/screen-frame";
import { DESTINATIONS, type Destination } from "@/constants/destinations";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { IconButton } from "@/components/silver/icon-button";
import { dockSlotsAtom } from "@/state/dock.state";
import { Ionicons } from "@expo/vector-icons";
import { useRouter, type Href } from "expo-router";
import { atom, useAtom, useAtomValue } from "jotai";
import { Pressable, ScrollView, Text, View } from "react-native";

/** Kept outside the component so the choice survives switching tabs. */
const moreViewAtom = atom<"list" | "grid">("list");

type Row = { key: string; label: string; hint: string; icon: keyof typeof Ionicons.glyphMap; href: Href };

/** Destination ids per group, in display order. A destination pinned to the tab bar drops out of its group. */
const GROUPS: { title: string; ids: string[] }[] = [
  { title: "Zakat and tax", ids: ["zakat", "tax", "reminders"] },
  { title: "Money", ids: ["home", "activity", "commitment", "reports", "goals"] },
  { title: "Private and settings", ids: ["vault", "backup", "theme"] },
];

const CUSTOMIZE: Row = {
  key: "customize",
  label: "Customize tab bar",
  hint: "Choose and arrange the tab bar shortcuts",
  icon: "options-outline",
  href: "/dock-settings",
};

const toRow = (d: Destination): Row => ({ key: d.id, label: d.label, hint: d.hint, icon: d.icon, href: d.href });

/** Quick-access page behind the dock's More tab. Every destination not on the tab bar, grouped by purpose. */
export function MoreScreen() {
  const router = useRouter();
  const slots = useAtomValue(dockSlotsAtom);
  const [view, setView] = useAtom(moreViewAtom);
  const grid = view === "grid";

  const open = (href: Href) => {
    haptic.select();
    router.push(href);
  };

  const groups = GROUPS.map((g) => ({
    title: g.title,
    rows: g.ids
      .filter((id) => !slots.includes(id))
      .map((id) => DESTINATIONS.find((d) => d.id === id))
      .filter((d): d is Destination => !!d)
      .map(toRow),
  })).filter((g) => g.rows.length > 0);

  // Quick access: icons float straight on the ground, no enclosing box.
  const COLS = 3;
  const renderTile = (row: Row | null, i: number) => {
    if (!row) return <View key={`pad-${i}`} style={{ width: "33.333%" }} />;
    return (
      <Pressable
        key={row.key}
        accessibilityRole="button"
        accessibilityLabel={`${row.label}. ${row.hint}`}
        onPress={() => open(row.href)}
        style={({ pressed }) => ({
          width: "33.333%",
          alignItems: "center",
          gap: 10,
          paddingVertical: 14,
          paddingHorizontal: 4,
          opacity: pressed ? PRESSED_OPACITY : 1,
        })}
      >
        <View
          style={{
            width: 60,
            height: 60,
            borderRadius: 20,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.plate,
            borderWidth: 1,
            borderColor: palette.hairlineSoft,
            shadowColor: "#000",
            shadowOpacity: 0.35,
            shadowRadius: 10,
            shadowOffset: { width: 0, height: 6 },
            elevation: 3,
          }}
        >
          <Ionicons name={row.icon} size={28} color={palette.verdigrisLt} />
        </View>
        <Text
          numberOfLines={2}
          maxFontSizeMultiplier={1.2}
          className="text-center font-sans-medium text-[13px] leading-[17px] text-ink-bright"
        >
          {row.label}
        </Text>
      </Pressable>
    );
  };

  const renderGrid = (rows: Row[]) => {
    // Pad the last row so a short row keeps the same column alignment.
    const cells: (Row | null)[] = [...rows, ...Array((COLS - (rows.length % COLS)) % COLS).fill(null)];
    return <View style={{ flexDirection: "row", flexWrap: "wrap" }}>{cells.map(renderTile)}</View>;
  };

  const renderGroup = (rows: Row[]) =>
    grid ? renderGrid(rows) : <Plate>{rows.map((r, n) => renderRow(r, n === rows.length - 1))}</Plate>;

  const renderRow = (row: Row, last: boolean) => (
    <Pressable
      key={row.key}
      accessibilityRole="button"
      accessibilityLabel={`${row.label}. ${row.hint}`}
      onPress={() => open(row.href)}
      style={({ pressed }) => ({
        minHeight: 64,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        paddingVertical: 10,
        opacity: pressed ? PRESSED_OPACITY : 1,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: palette.hairlineSoft,
      })}
    >
      <View
        style={{ width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: palette.ground }}
      >
        <Ionicons name={row.icon} size={20} color={palette.verdigrisLt} />
      </View>
      <View style={{ flex: 1 }}>
        <Text maxFontSizeMultiplier={1.3} className="font-sans-semibold text-[15px] leading-5 text-ink-bright">
          {row.label}
        </Text>
        <Text maxFontSizeMultiplier={1.3} className="font-sans text-[12px] leading-4 text-ink-soft">
          {row.hint}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={palette.inkSoft} />
    </Pressable>
  );

  return (
    <ScreenFrame
      title="More"
      right={
        <IconButton
          icon={grid ? "list-outline" : "grid-outline"}
          label={grid ? "Switch to list view" : "Switch to quick access grid"}
          onPress={() => setView(grid ? "list" : "grid")}
        />
      }
    >
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: DOCK_CLEARANCE }}
        showsVerticalScrollIndicator={false}
      >
        {grid ? (
          // Quick access: one flat grid, no categories.
          renderGroup([...groups.flatMap((g) => g.rows), CUSTOMIZE])
        ) : (
          <>
            {groups.map((g, i) => (
              <View key={g.title}>
                <Text
                  accessibilityRole="header"
                  className="mb-3 font-sans-semibold text-[17px] leading-6 text-ink-bright"
                  style={{ marginTop: i === 0 ? 0 : 28 }}
                >
                  {g.title}
                </Text>
                {renderGroup(g.rows)}
              </View>
            ))}

            <Text accessibilityRole="header" className="mb-3 mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">
              Tab bar
            </Text>
            {renderGroup([CUSTOMIZE])}
          </>
        )}
      </ScrollView>
    </ScreenFrame>
  );
}
