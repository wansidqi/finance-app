import { useMemo, useRef, useState } from "react";
import { ScrollView, ScrollViewContent, TapGestureRecognizer, View } from "nitro-ui-renderer";
import { useAtom } from "jotai";
import { AppText } from "../components/silver/app-text";
import { Plate } from "../components/silver/plate";
import { ScreenFrame } from "../components/silver/screen-frame";
import { SilverIcon } from "../components/silver/silver-icon";
import {
  DEFAULT_DOCK_SLOTS,
  DESTINATIONS,
  getDestination,
} from "../constants/destinations";
import { haptic } from "../constants/motion";
import { CONTENT_INSET, palette } from "../constants/palette";
import { goBack } from "../hooks/use-destination-nav";
import { setDockSlots as persistDockSlots } from "../local/ui-settings-service";
import { dockSlotsAtom } from "../state/dock.state";

// Pixel-exact port of mobile/app/dock-settings.tsx: live preview bar,
// "In the tab bar" rows with radio + move arrows, "Available" rows that
// replace the selected slot, and immediate save on every change (atom +
// persistence, no staging/Save button). Mobile's shipped preview defects
// are replicated as-is: the preview "+" is a flat 40px circle (not the
// dock's raised 56px button) and the fixed last cell reads "More...".
// Selected slot treatment is mobile's radio-button-on in verdigrisLt
// (there is no gold treatment in mobile's file); the focused preview/dock
// glyph swap (outline -> filled) is also as shipped.

const SLOT_POSITION = ["Far left", "Left of +", "Right of +"];

function ArrowButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: string;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  void label;
  const latest = useRef({ onPress, disabled });
  latest.current = { onPress, disabled };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (!latest.current.disabled) latest.current.onPress();
    };
    return recognizer;
  }, []);
  return (
    <View
      isUserInteractionEnabled={!disabled}
      layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
      style={{ opacity: disabled ? 0.25 : 1 }}
      gestureRecognizers={[tap]}
    >
      <SilverIcon name={icon} size={20} color={palette.ink} />
    </View>
  );
}

export function DockSettingsScreen() {
  const [slots, setSlotsAtom] = useAtom(dockSlotsAtom);
  const [selected, setSelected] = useState(0);
  const available = DESTINATIONS.filter((d) => !slots.includes(d.id));
  const isDefault = slots.every((id, i) => id === DEFAULT_DOCK_SLOTS[i]);

  const save = (next: string[]) => {
    haptic.select();
    setSlotsAtom(next);
    persistDockSlots(next).catch((err) => console.warn("Failed to save tab bar layout", err));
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
    <ScreenFrame title="Customize tab bar" onBack={() => goBack()} dock={false}>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 12 }} numberOfLines={2}>
            Pick the three shortcuts around the + button. More always stays at the end and holds everything else.
          </AppText>

          {/* Live preview; tapping a slot selects it for replacing. */}
          <View
            layout={{ height: 64, flexDirection: "row", alignItems: "center", marginBottom: 24, borderWidth: 1 }}
            style={{ background: palette.plate, borderColor: palette.hairlineSoft, cornerRadius: 16 }}
          >
            {slots.map((id, i) => {
              const d = getDestination(id);
              if (!d) return null;
              const active = i === selected;
              const cell = (
                <PreviewCell
                  key={id}
                  label={d.short}
                  icon={active ? d.iconFocused : d.icon}
                  active={active}
                  onPress={() => setSelected(i)}
                />
              );
              if (i !== 1) return cell;
              return [
                cell,
                <View key="add" layout={{ width: 56, alignItems: "center" }}>
                  <View
                    layout={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}
                    style={{ background: palette.verdigris, cornerRadius: 20 }}
                  >
                    <SilverIcon name="add" size={22} color={palette.inkBright} />
                  </View>
                </View>,
              ];
            })}
            <View layout={{ flex: 1, alignItems: "center", gap: 3 }} style={{ opacity: 0.6 }}>
              <SilverIcon name="grid-outline" size={20} color={palette.inkSoft} />
              <AppText fontSize={11} lineHeight={14} color={palette.inkSoft} numberOfLines={1}>
                More...
              </AppText>
            </View>
          </View>

          <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
            In the tab bar
          </AppText>
          <Plate>
            {slots.map((id, i) => {
              const d = getDestination(id);
              if (!d) return null;
              const active = i === selected;
              return (
                <View key={id}>
                  <View layout={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 }}>
                    <SlotRowBody
                      destinationLabel={d.label}
                      selected={active}
                      onPress={() => setSelected(i)}
                      flex
                    >
                      <SilverIcon name={d.icon} size={20} color={palette.verdigrisLt} />
                      <View layout={{ flex: 1 }}>
                        <AppText color={palette.inkBright} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {d.label}
                        </AppText>
                        <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
                          {SLOT_POSITION[i]}
                        </AppText>
                      </View>
                    </SlotRowBody>
                    <ArrowButton icon="chevron-up" label={`Move ${d.label} left`} disabled={i === 0} onPress={() => move(i, i - 1)} />
                    <ArrowButton
                      icon="chevron-down"
                      label={`Move ${d.label} right`}
                      disabled={i === slots.length - 1}
                      onPress={() => move(i, i + 1)}
                    />
                  </View>
                  {i === slots.length - 1 ? null : <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} />}
                </View>
              );
            })}
          </Plate>

          <AppText color={palette.inkBright} fontWeight="semibold" fontSize={17} lineHeight={24} layout={{ marginTop: 28, marginBottom: 4 }} numberOfLines={1} iosRenderer="core-text">
            Available
          </AppText>
          <AppText color={palette.inkSoft} fontSize={13} lineHeight={20} layout={{ marginBottom: 12 }} numberOfLines={2}>
            Tap one to put it in place of {getDestination(slots[selected])?.label ?? "the selected slot"}.
          </AppText>
          <Plate>
            {available.map((d, i) => (
              <AvailableRow key={d.id} label={d.label} hint={d.hint} icon={d.icon} divider={i < available.length - 1} onPress={() => replace(d.id)} />
            ))}
          </Plate>

          {!isDefault ? (
            <ResetRow
              onPress={() => {
                save([...DEFAULT_DOCK_SLOTS]);
                setSelected(0);
              }}
            />
          ) : null}
        </ScrollViewContent>
      </ScrollView>
    </ScreenFrame>
  );
}

function PreviewCell({
  label,
  icon,
  active,
  onPress,
}: {
  label: string;
  icon: string;
  active: boolean;
  onPress: () => void;
}) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  const color = active ? palette.verdigrisLt : palette.inkSoft;
  return (
    <View layout={{ flex: 1, height: 64, alignItems: "center", justifyContent: "center", gap: 3 }} gestureRecognizers={[tap]}>
      <SilverIcon name={icon} size={20} color={color} />
      <AppText fontWeight={active ? "semibold" : "regular"} fontSize={11} lineHeight={14} color={color} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

/** The radio + content tap area of an "In the tab bar" row (mobile's inner TouchableOpacity). */
function SlotRowBody({
  destinationLabel,
  selected,
  onPress,
  flex,
  children,
}: {
  destinationLabel: string;
  selected: boolean;
  onPress: () => void;
  flex?: boolean;
  children: React.ReactNode;
}) {
  void destinationLabel;
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  return (
    <View layout={{ flex: flex ? 1 : undefined, flexDirection: "row", alignItems: "center", gap: 12 }} gestureRecognizers={[tap]}>
      <SilverIcon
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={22}
        color={selected ? palette.verdigrisLt : palette.inkSoft}
      />
      {children}
    </View>
  );
}

function AvailableRow({
  label,
  hint,
  icon,
  divider,
  onPress,
}: {
  label: string;
  hint: string;
  icon: string;
  divider: boolean;
  onPress: () => void;
}) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  return (
    <View>
      <View layout={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12 }} gestureRecognizers={[tap]}>
        <SilverIcon name={icon} size={20} color={palette.verdigrisLt} />
        <View layout={{ flex: 1 }}>
          <AppText color={palette.inkBright} fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {label}
          </AppText>
          <AppText color={palette.inkSoft} fontSize={12} lineHeight={16} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {hint}
          </AppText>
        </View>
        <SilverIcon name="swap-vertical" size={18} color={palette.inkSoft} />
      </View>
      {divider ? <View layout={{ height: 1 }} style={{ background: palette.hairlineSoft }} /> : null}
    </View>
  );
}

function ResetRow({ onPress }: { onPress: () => void }) {
  const latest = useRef(onPress);
  latest.current = onPress;
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => latest.current();
    return recognizer;
  }, []);
  return (
    <View layout={{ marginTop: 24, minHeight: 44, alignItems: "center", justifyContent: "center" }} gestureRecognizers={[tap]}>
      <AppText color={palette.verdigrisLt} fontWeight="semibold" fontSize={15} numberOfLines={1} iosRenderer="core-text">
        Reset to default
      </AppText>
    </View>
  );
}
