import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { DEFAULT_DOCK_SLOTS, DESTINATIONS, getDestination } from "@/constants/destinations";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { setDockSlots } from "@/local/ui-settings-service";
import { dockSlotsAtom } from "@/state/dock.state";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useAtom } from "jotai";
import { useState } from "react";
import { Pressable, ScrollView, Text, TouchableOpacity, View } from "react-native";

const SLOT_POSITION = ["Far left", "Left of +", "Right of +"];

/** Lets the user choose which three destinations sit in the tab bar, and in what order. More stays fixed. */
export default function DockSettingsScreen() {
  const router = useRouter();
  const [slots, setSlotsAtom] = useAtom(dockSlotsAtom);
  const [selected, setSelected] = useState(0);
  const available = DESTINATIONS.filter((d) => !slots.includes(d.id));
  const isDefault = slots.every((id, i) => id === DEFAULT_DOCK_SLOTS[i]);

  const save = (next: string[]) => {
    haptic.select();
    setSlotsAtom(next);
    setDockSlots(next).catch((err) => console.warn("Failed to save tab bar layout", err));
  };

  const move = (from: number, to: number) => {
    const next = [...slots];
    [next[from], next[to]] = [next[to], next[from]];
    save(next);
    setSelected(to);
  };

  const replace = (id: string) => {
    const next = [...slots];
    next[selected] = id;
    save(next);
  };

  return (
    <ScreenFrame title="Customize tab bar" onBack={() => router.back()} dock={false}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        <Text className="mb-3 font-sans text-[14px] leading-5 text-ink-soft">
          Pick the three shortcuts around the + button. More always stays at the end and holds everything else.
        </Text>

        {/* Live preview; tapping a slot selects it for replacing. */}
        <View
          accessibilityLabel="Tab bar preview"
          className="mb-6 flex-row items-center rounded-2xl"
          style={{ height: 64, backgroundColor: palette.plate, borderWidth: 1, borderColor: palette.hairlineSoft }}
        >
          {slots.map((id, i) => {
            const d = getDestination(id);
            if (!d) return null;
            const active = i === selected;
            const cell = (
              <Pressable
                key={id}
                onPress={() => setSelected(i)}
                accessibilityRole="button"
                accessibilityLabel={`Select slot ${i + 1}, ${d.label}`}
                accessibilityState={{ selected: active }}
                style={{ flex: 1, height: 64, alignItems: "center", justifyContent: "center", gap: 3 }}
              >
                <Ionicons name={active ? d.iconFocused : d.icon} size={20} color={active ? palette.verdigrisLt : palette.inkSoft} />
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                  style={{ fontSize: 11, lineHeight: 14, fontWeight: active ? "600" : "400", color: active ? palette.verdigrisLt : palette.inkSoft }}
                >
                  {d.short}
                </Text>
              </Pressable>
            );
            if (i !== 1) return cell;
            return [
              cell,
              <View key="add" style={{ width: 56, alignItems: "center" }}>
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: palette.verdigris,
                  }}
                >
                  <Ionicons name="add" size={22} color={palette.inkBright} />
                </View>
              </View>,
            ];
          })}
          <View style={{ flex: 1, alignItems: "center", gap: 3, opacity: 0.6 }}>
            <Ionicons name="grid-outline" size={20} color={palette.inkSoft} />
            <Text style={{ fontSize: 11, lineHeight: 14, color: palette.inkSoft }}>More...</Text>
          </View>
        </View>

        <Text className="mb-3 font-sans-semibold text-[17px] leading-6 text-ink-bright">In the tab bar</Text>
        <Plate>
          {slots.map((id, i) => {
            const d = getDestination(id);
            if (!d) return null;
            const active = i === selected;
            return (
              <View
                key={id}
                className="min-h-14 flex-row items-center gap-3 py-2"
                style={i === slots.length - 1 ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
              >
                <TouchableOpacity
                  activeOpacity={PRESSED_OPACITY}
                  onPress={() => setSelected(i)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Slot ${i + 1}, ${d.label}`}
                  className="flex-1 flex-row items-center gap-3"
                >
                  <Ionicons
                    name={active ? "radio-button-on" : "radio-button-off"}
                    size={22}
                    color={active ? palette.verdigrisLt : palette.inkSoft}
                  />
                  <Ionicons name={d.icon} size={20} color={palette.verdigrisLt} />
                  <View className="flex-1">
                    <Text className="font-sans-semibold text-[15px] leading-5 text-ink-bright">{d.label}</Text>
                    <Text className="font-sans text-[12px] leading-4 text-ink-soft">{SLOT_POSITION[i]}</Text>
                  </View>
                </TouchableOpacity>
                <ArrowButton icon="chevron-up" label={`Move ${d.label} left`} disabled={i === 0} onPress={() => move(i, i - 1)} />
                <ArrowButton
                  icon="chevron-down"
                  label={`Move ${d.label} right`}
                  disabled={i === slots.length - 1}
                  onPress={() => move(i, i + 1)}
                />
              </View>
            );
          })}
        </Plate>

        <Text className="mb-1 mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">Available</Text>
        <Text className="mb-3 font-sans text-[13px] leading-5 text-ink-soft">
          Tap one to put it in place of {getDestination(slots[selected])?.label ?? "the selected slot"}.
        </Text>
        <Plate>
          {available.map((d, i) => (
            <TouchableOpacity
              key={d.id}
              activeOpacity={PRESSED_OPACITY}
              onPress={() => replace(d.id)}
              accessibilityRole="button"
              accessibilityLabel={`Put ${d.label} in slot ${selected + 1}`}
              className="min-h-14 flex-row items-center gap-3 py-3"
              style={i === available.length - 1 ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
            >
              <Ionicons name={d.icon} size={20} color={palette.verdigrisLt} />
              <View className="flex-1">
                <Text className="font-sans-semibold text-[15px] leading-5 text-ink-bright">{d.label}</Text>
                <Text className="font-sans text-[12px] leading-4 text-ink-soft">{d.hint}</Text>
              </View>
              <Ionicons name="swap-vertical" size={18} color={palette.inkSoft} />
            </TouchableOpacity>
          ))}
        </Plate>

        {!isDefault && (
          <TouchableOpacity
            activeOpacity={PRESSED_OPACITY}
            onPress={() => {
              save([...DEFAULT_DOCK_SLOTS]);
              setSelected(0);
            }}
            accessibilityRole="button"
            className="mt-6 min-h-11 items-center justify-center"
          >
            <Text className="font-sans-semibold text-[15px] text-verdigris-lt">Reset to default</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </ScreenFrame>
  );
}

function ArrowButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: "chevron-up" | "chevron-down";
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      className="h-11 w-11 items-center justify-center"
      style={({ pressed }) => ({ opacity: disabled ? 0.25 : pressed ? PRESSED_OPACITY : 1 })}
    >
      <Ionicons name={icon} size={20} color={palette.ink} />
    </Pressable>
  );
}
