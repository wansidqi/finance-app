import { useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, ScrollViewContent, TapGestureRecognizer, Text, View } from "nitro-ui-renderer";
import { useAtomValue, useSetAtom } from "jotai";
import { Plate } from "../components/silver/plate";
import { ScreenFrame } from "../components/silver/screen-frame";
import { SilverButton } from "../components/silver/silver-button";
import { SilverIcon } from "../components/silver/silver-icon";
import {
  DOCK_SLOT_COUNT,
  DEFAULT_DOCK_SLOTS,
  DESTINATIONS,
  normalizeDockSlots,
  type Destination,
} from "../constants/destinations";
import { haptic } from "../constants/motion";
import { CONTENT_INSET, palette } from "../constants/palette";
import { goBack } from "../hooks/use-destination-nav";
import { getDockSlots, setDockSlots as persistDockSlots } from "../local/ui-settings-service";
import { dockSlotsAtom } from "../state/dock.state";

// Customize tab bar: pick which DOCK_SLOT_COUNT destinations are pinned, in
// tap order (first tapped = first slot). Selection is staged locally and only
// applied (atom + ui-settings persistence) when Save is pressed with exactly
// DOCK_SLOT_COUNT destinations chosen.
//
// Divergence from mobile/app/dock-settings.tsx: mobile replaces a chosen slot
// in place, reorders with arrows, and saves every change immediately (the bar
// always holds exactly 3). Here taps toggle membership and Save commits, so
// the selection can transiently hold fewer than 3 (Save stays disabled).

type RowProps = {
  destination: Destination;
  /** 0-based slot index when pinned, -1 when not selected. */
  slotIndex: number;
  /** Full bar and this destination is not in it: taps are ignored. */
  disabled: boolean;
  divider: boolean;
  onToggle: (id: string) => void;
};

function DestinationRow({ destination, slotIndex, disabled, divider, onToggle }: RowProps) {
  const selected = slotIndex >= 0;
  const latest = useRef({ id: destination.id, disabled, onToggle });
  latest.current = { id: destination.id, disabled, onToggle };
  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (!latest.current.disabled) latest.current.onToggle(latest.current.id);
    };
    return recognizer;
  }, []);

  return (
    <>
      {divider ? <View layout={{ height: 1, marginHorizontal: 2 }} style={{ background: palette.hairlineSoft }} /> : null}
      <View
        isUserInteractionEnabled={!disabled}
        layout={{
          minHeight: 56,
          flexDirection: "row",
          alignItems: "center",
          paddingVertical: 10,
          gap: 12,
          borderWidth: selected ? 1 : 0,
          paddingHorizontal: selected ? 8 : 0,
        }}
        style={{ borderColor: palette.gold, cornerRadius: 14, opacity: disabled ? 0.45 : 1 }}
        gestureRecognizers={[tap]}
      >
        <View
          layout={{ width: 40, height: 40, borderWidth: 1, alignItems: "center", justifyContent: "center" }}
          style={{
            borderColor: selected ? palette.gold : palette.hairlineSoft,
            background: palette.groundHi,
            cornerRadius: 12,
          }}
        >
          <SilverIcon name={selected ? destination.iconFocused : destination.icon} size={20} color={selected ? palette.gold : palette.verdigrisLt} />
        </View>
        <View layout={{ flex: 1 }}>
          <Text color={palette.inkBright} fontSize={15} fontWeight="semibold" numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {destination.label}
          </Text>
          <Text color={palette.inkSoft} fontSize={12} layout={{ marginTop: 2 }} numberOfLines={1} ellipsizeMode="tail" iosRenderer="core-text">
            {destination.hint}
          </Text>
        </View>
        {selected ? (
          <View layout={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View
              layout={{ width: 24, height: 24, alignItems: "center", justifyContent: "center" }}
              style={{ background: palette.gold, cornerRadius: 12 }}
            >
              <Text color={palette.ground} fontSize={12} fontWeight="bold" numberOfLines={1} iosRenderer="core-text">
                {String(slotIndex + 1)}
              </Text>
            </View>
            <SilverIcon name="checkmark" size={20} color={palette.verdigrisLt} />
          </View>
        ) : (
          <View layout={{ width: 24, height: 24, borderWidth: 1 }} style={{ borderColor: palette.hairlineSoft, cornerRadius: 12 }} />
        )}
      </View>
    </>
  );
}

export function DockSettingsScreen() {
  const slots = useAtomValue(dockSlotsAtom);
  const setDockSlotsAtom = useSetAtom(dockSlotsAtom);
  const [selected, setSelected] = useState<string[]>(() => normalizeDockSlots(slots));
  const [saving, setSaving] = useState(false);
  // Guards the mount-time refresh below from clobbering an in-flight edit.
  const dirtyRef = useRef(false);

  // Best-effort refresh: the app root already hydrates dockSlotsAtom, but
  // re-read the persisted slots in case they changed since startup.
  useEffect(() => {
    let alive = true;
    getDockSlots()
      .then((fresh) => {
        if (alive && !dirtyRef.current) setSelected(normalizeDockSlots(fresh));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const full = selected.length >= DOCK_SLOT_COUNT;

  const toggle = (id: string) => {
    if (saving) return;
    dirtyRef.current = true;
    haptic.select();
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((s) => s !== id);
      if (prev.length >= DOCK_SLOT_COUNT) return prev;
      return [...prev, id];
    });
  };

  const reset = () => {
    if (saving) return;
    dirtyRef.current = true;
    haptic.select();
    setSelected([...DEFAULT_DOCK_SLOTS]);
  };

  const save = async () => {
    if (saving || selected.length !== DOCK_SLOT_COUNT) return;
    setSaving(true);
    try {
      const next = normalizeDockSlots(selected);
      await persistDockSlots(next);
      setDockSlotsAtom(next);
      haptic.success();
      goBack();
    } catch (err) {
      console.warn("Failed to save tab bar layout", err);
    } finally {
      setSaving(false);
    }
  };

  const isDefault = selected.length === DEFAULT_DOCK_SLOTS.length && selected.every((id, i) => id === DEFAULT_DOCK_SLOTS[i]);
  const remaining = DOCK_SLOT_COUNT - selected.length;

  return (
    <ScreenFrame title="Customize tab bar" onBack={goBack} dock={false}>
      <ScrollView layout={{ flex: 1 }}>
        <ScrollViewContent layout={{ paddingHorizontal: CONTENT_INSET, paddingTop: 8, paddingBottom: 40 }}>
          <Text color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginBottom: 12 }} numberOfLines={3}>
            Pick the three shortcuts around the + button, in order. More always stays at the end and holds everything else.
          </Text>
          <Text color={remaining > 0 ? palette.inkSoft : palette.gold} fontSize={13} fontWeight="semibold" layout={{ marginBottom: 12 }} numberOfLines={1} iosRenderer="core-text">
            {remaining > 0 ? `${selected.length} of ${DOCK_SLOT_COUNT} selected — pick ${remaining} more` : `${DOCK_SLOT_COUNT} selected — in bar order`}
          </Text>

          <Plate padded={false} layout={{ paddingHorizontal: 16, paddingVertical: 4 }}>
            {DESTINATIONS.map((d, i) => (
              <DestinationRow
                key={d.id}
                destination={d}
                slotIndex={selected.indexOf(d.id)}
                disabled={full && !selected.includes(d.id)}
                divider={i > 0}
                onToggle={toggle}
              />
            ))}
          </Plate>

          <View layout={{ marginTop: 20 }}>
            <SilverButton label="Save tab bar" full disabled={selected.length !== DOCK_SLOT_COUNT} loading={saving} onPress={save} />
          </View>
          {!isDefault ? (
            <View layout={{ marginTop: 8, alignItems: "center" }}>
              <SilverButton label="Reset to default" variant="text" onPress={reset} />
            </View>
          ) : null}
        </ScrollViewContent>
      </ScrollView>
    </ScreenFrame>
  );
}
