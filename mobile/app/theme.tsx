import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { PushedScreen } from "@/components/silver/screen-mode";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET, palette } from "@/constants/palette";
import { transitionTheme } from "@/constants/theme-transition";
import { applyPalette, getTheme, syncCssVariables, THEMES } from "@/constants/themes";
import { setThemeSettings } from "@/local/ui-settings-service";
import { customThemeAtom, themeIdAtom, themeReopen } from "@/state/theme.state";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useAtom } from "jotai";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";

export default function ThemeRoute() {
  return (
    <PushedScreen>
      <ThemeScreen />
    </PushedScreen>
  );
}

export function ThemeScreen() {
  const router = useRouter();
  const [themeId, setThemeIdAtom] = useAtom(themeIdAtom);
  const [custom] = useAtom(customThemeAtom);

  const choose = (id: string) => {
    if (id === themeId) return;
    haptic.select();
    transitionTheme(getTheme(id, custom).colors.ground, () => {
      setThemeSettings(id).catch((err) => console.warn("Failed to persist theme", err));
      applyPalette(id, custom);
      syncCssVariables();
      // The remount resets navigation; the root layout reopens this screen.
      themeReopen.pending = true;
      setThemeIdAtom(id);
    });
  };

  return (
    <ScreenFrame title="Theme" onBack={() => router.back()} dock={false}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        <Text className="mb-3 font-sans text-[14px] leading-5 text-ink-soft">
          Pick the colours used across the app. Your choice is saved on this device.
        </Text>
        <Plate>
          {THEMES.map((t, i) => {
            const selected = t.id === themeId;
            return (
              <TouchableOpacity
                key={t.id}
                activeOpacity={PRESSED_OPACITY}
                onPress={() => choose(t.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={t.name}
                className="min-h-14 flex-row items-center gap-3 py-3"
                style={i === THEMES.length - 1 ? undefined : { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft }}
              >
                <View
                  className="flex-row overflow-hidden rounded-xl"
                  style={{ width: 64, height: 36, borderWidth: 1, borderColor: palette.hairlineSoft }}
                >
                  {[t.colors.ground, t.colors.plateHi, t.colors.verdigris, t.colors.verdigrisLt, t.colors.gold].map((c, n) => (
                    <View key={n} style={{ flex: 1, backgroundColor: c }} />
                  ))}
                </View>
                <View className="flex-1">
                  <Text className="font-sans-semibold text-[15px] leading-5 text-ink-bright">{t.name}</Text>
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft">{t.hint}</Text>
                </View>
                <Ionicons
                  name={selected ? "radio-button-on" : "radio-button-off"}
                  size={22}
                  color={selected ? palette.verdigrisLt : palette.inkSoft}
                />
              </TouchableOpacity>
            );
          })}
        </Plate>

        <Text className="mb-3 mt-7 font-sans-semibold text-[17px] leading-6 text-ink-bright">Customize</Text>
        <Plate>
          <TouchableOpacity
            activeOpacity={PRESSED_OPACITY}
            onPress={() => router.push("/theme-custom")}
            accessibilityRole="button"
            accessibilityLabel="Customize colours"
            className="min-h-14 flex-row items-center gap-3 py-3"
          >
            <View
              className="flex-row overflow-hidden rounded-xl"
              style={{ width: 64, height: 36, borderWidth: 1, borderColor: palette.hairlineSoft }}
            >
              {[custom.background, custom.accent, custom.vein, custom.text].map((c, n) => (
                <View key={n} style={{ flex: 1, backgroundColor: c }} />
              ))}
            </View>
            <View className="flex-1">
              <Text className="font-sans-semibold text-[15px] leading-5 text-ink-bright">
                Custom colours{themeId === "custom" ? " (active)" : ""}
              </Text>
              <Text className="font-sans text-[12px] leading-4 text-ink-soft">Pick your own palette</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={palette.inkSoft} />
          </TouchableOpacity>
        </Plate>
      </ScrollView>
    </ScreenFrame>
  );
}
