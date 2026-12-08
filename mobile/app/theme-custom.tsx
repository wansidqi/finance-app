import { ColorPicker } from "@/components/silver/color-picker";
import { Plate } from "@/components/silver/plate";
import { ScreenFrame } from "@/components/silver/screen-frame";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { CONTENT_INSET } from "@/constants/palette";
import { transitionTheme } from "@/constants/theme-transition";
import { applyPalette, buildCustomColors, syncCssVariables, DEFAULT_CUSTOM, type CustomTheme } from "@/constants/themes";
import { setThemeSettings } from "@/local/ui-settings-service";
import { customThemeAtom, themeIdAtom, themeReopen } from "@/state/theme.state";
import { useRouter } from "expo-router";
import { useAtom, useSetAtom } from "jotai";
import { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";

const FIELDS: { key: keyof CustomTheme; label: string; hint: string }[] = [
  { key: "background", label: "Background", hint: "Screens and cards are tinted from this" },
  { key: "accent", label: "Accent", hint: "Buttons, bars and highlights" },
  { key: "vein", label: "Line & icon", hint: "Borders and icon colour" },
  { key: "text", label: "Text", hint: "Main text; softer greys are derived" },
];

export default function ThemeCustomScreen() {
  const router = useRouter();
  const [saved] = useAtom(customThemeAtom);
  const setCustomAtom = useSetAtom(customThemeAtom);
  const setThemeIdAtom = useSetAtom(themeIdAtom);
  const [draft, setDraft] = useState<CustomTheme>(saved);
  const [editing, setEditing] = useState<keyof CustomTheme>("background");

  // Preview uses the draft's own derived colours, independent of the live theme.
  const c = buildCustomColors(draft);

  const apply = () => {
    haptic.success();
    transitionTheme(c.ground, () => {
      setThemeSettings("custom", draft).catch((err) => console.warn("Failed to persist theme", err));
      applyPalette("custom", draft);
      syncCssVariables();
      themeReopen.pending = true;
      setCustomAtom(draft);
      setThemeIdAtom("custom");
    });
  };

  return (
    <ScreenFrame title="Custom colours" onBack={() => router.back()} dock={false}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
      >
        {/* Live preview of the draft */}
        <View style={{ backgroundColor: c.ground, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: c.goldDeep }}>
          <View style={{ backgroundColor: c.plate, borderRadius: 12, padding: 12, gap: 6 }}>
            <Text style={{ color: c.inkBright, fontSize: 16, fontWeight: "600" }}>Preview</Text>
            <Text style={{ color: c.inkSoft, fontSize: 13 }}>This is how cards and text will look.</Text>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: c.plateHi, overflow: "hidden" }}>
              <View style={{ width: "62%", height: 8, backgroundColor: c.verdigris }} />
            </View>
            <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
              <View style={{ backgroundColor: c.verdigris, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 }}>
                <Text style={{ color: c.ground, fontWeight: "600" }}>Button</Text>
              </View>
              <View style={{ borderColor: c.gold, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 }}>
                <Text style={{ color: c.verdigrisLt, fontWeight: "600" }}>Outline</Text>
              </View>
            </View>
          </View>
        </View>

        <Plate className="mt-6">
          {FIELDS.map((f, i) => {
            const active = editing === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                activeOpacity={PRESSED_OPACITY}
                onPress={() => setEditing(f.key)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Edit ${f.label} colour`}
                className="min-h-14 flex-row items-center gap-3 py-2"
                style={i === FIELDS.length - 1 ? undefined : { borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.08)" }}
              >
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 12,
                    backgroundColor: draft[f.key],
                    borderWidth: active ? 3 : 1,
                    borderColor: active ? "#ffffff" : "rgba(255,255,255,0.35)",
                  }}
                />
                <View className="flex-1">
                  <Text className="font-sans-semibold text-[15px] leading-5 text-ink-bright">{f.label}</Text>
                  <Text className="font-sans text-[12px] leading-4 text-ink-soft">{f.hint}</Text>
                </View>
                <Text className="font-sans text-[13px] text-ink-soft">{draft[f.key]}</Text>
              </TouchableOpacity>
            );
          })}
        </Plate>

        <Plate className="mt-4">
          <ColorPicker value={draft[editing]} onChange={(hex) => setDraft((d) => ({ ...d, [editing]: hex }))} />
        </Plate>

        <View className="mt-6 gap-3">
          <SilverButton label="Apply custom colours" variant="primary" full onPress={apply} />
          <SilverButton label="Reset to default" variant="secondary" full onPress={() => setDraft(DEFAULT_CUSTOM)} />
        </View>
      </ScrollView>
    </ScreenFrame>
  );
}
