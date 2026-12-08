import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import {
  CaptureHealth,
  captureHealth,
  captureMode,
  openAppSettings,
  openNotificationAccessSettings,
  reconnectListener,
} from "@/modules/transaction-capture";
import { useEffect, useState } from "react";
import { AppState, Linking, ScrollView, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";

type Props = { visible: boolean; onClose: () => void };

/** How to turn on automatic capture: notification access on Android, a Shortcuts automation on iOS. */
export function CaptureSetupSheet({ visible, onClose }: Props) {
  const { height } = useWindowDimensions();
  const mode = captureMode();

  return (
    <SheetHost visible={visible} onClose={onClose}>
      <Sheet title="Capture payments automatically" onClose={onClose}>
        <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: height * 0.66 }}>
          {mode === "notification" ? (
            <AndroidSetup visible={visible} />
          ) : mode === "shortcut" ? (
            <IosSetup />
          ) : (
            <Body>Automatic capture needs the installed app; it isn&apos;t available here.</Body>
          )}
        </ScrollView>
      </Sheet>
    </SheetHost>
  );
}

function AndroidSetup({ visible }: { visible: boolean }) {
  const [health, setHealth] = useState<CaptureHealth>(captureHealth);
  const [reconnecting, setReconnecting] = useState(false);
  const enabled = health !== "no-access" && health !== "unsupported";

  // Access can be on while the system has dropped the listener, so check the real
  // connection, not just the setting. Re-checked while open and on coming back from settings.
  useEffect(() => {
    if (!visible) return;
    const refresh = () => setHealth(captureHealth());
    refresh();
    const timer = setInterval(refresh, 2000);
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [visible]);

  // Reconnecting is asynchronous: give the system a moment before saying it failed.
  const reconnect = () => {
    setReconnecting(true);
    reconnectListener();
    setTimeout(() => {
      setHealth(captureHealth());
      setReconnecting(false);
    }, 2500);
  };

  return (
    <View className="pb-2">
      <StatusLine
        state={health === "connected" ? "on" : health === "disconnected" ? "warn" : "off"}
        label={
          health === "connected"
            ? "Working: payment alerts are being captured"
            : health === "disconnected"
              ? reconnecting
                ? "Reconnecting…"
                : "Access is on, but not receiving alerts"
              : "Off"
        }
      />
      {health === "disconnected" && (
        <>
          <Body>
            Android has disconnected the alert listener, which can happen after an app update or when the phone
            saves battery. Payments are not captured until it reconnects.
          </Body>
          <View className="mb-3">
            <SilverButton
              label={reconnecting ? "Reconnecting…" : "Reconnect"}
              variant="primary"
              full
              disabled={reconnecting}
              onPress={reconnect}
            />
          </View>
        </>
      )}
      <Body>
        When your bank or e-wallet app (Maybank, CIMB, Touch &apos;n Go, Grab and others) sends a payment alert
        mentioning RM, it&apos;s recorded as a transaction straight away, and the matching account&apos;s balance
        goes up or down.
      </Body>
      <AccountMatchingNote />
      <Body>
        Alerts are read on this phone only and nothing is uploaded. Chats, emails and other notifications are
        ignored.
      </Body>

      <View className="mt-2">
        <SilverButton
          label={enabled ? "Notification access settings" : "Turn on notification access"}
          variant={enabled ? "secondary" : "primary"}
          full
          onPress={openNotificationAccessSettings}
        />
      </View>

      <Heading>If it doesn&apos;t work</Heading>
      <Body>
        Toggle greyed out, or a &quot;Restricted setting&quot; message? Open App info, tap the ⋮ menu, choose
        Allow restricted settings, then try again.
      </Body>
      <LinkButton label="Open App info" onPress={openAppSettings} />
      <Body>
        Make sure transaction alerts are switched on inside your bank and e-wallet apps. Only completed payments
        are captured; promos and TAC codes are skipped.
      </Body>
    </View>
  );
}

function IosSetup() {
  return (
    <View className="pb-2">
      <Body>
        iPhone doesn&apos;t let apps read other apps&apos; notifications. Instead, a Shortcuts automation can send
        each Apple Pay payment here, recorded as a transaction the next time you open the app.
      </Body>
      <AccountMatchingNote />

      <Heading>Set it up once</Heading>
      <Step n={1}>Open the Shortcuts app, go to Automation and tap + (New Automation).</Step>
      <Step n={2}>Choose Transaction. Select your cards, choose Run Immediately, then tap Next.</Step>
      <Step n={3}>Tap New Blank Automation, add an action, search for Log Card Payment and add it.</Step>
      <Step n={4}>
        Tap Amount and pick Shortcut Input, then Amount. Do the same for Merchant (Merchant) and Card (Card or
        Pass).
      </Step>
      <Step n={5}>Tap Done. Your next Apple Pay payment shows up here when you open the app.</Step>

      <View className="mt-3">
        <SilverButton label="Open Shortcuts" variant="primary" full onPress={() => Linking.openURL("shortcuts://")} />
      </View>

      <Heading>Good to know</Heading>
      <Body>
        This only covers payments made with Apple Pay. Online banking, DuitNow, FPX and e-wallet payments still
        need adding by hand.
      </Body>
    </View>
  );
}

function AccountMatchingNote() {
  return (
    <Body>
      Each payment goes to the account named after the bank or card (MAE goes to your Maybank account). A
      payment from an app you have no account for, like Grab, is listed with no account and moves no balance.
      If one lands in the wrong account, or none, edit it and pick the right one: later payments from that
      bank or card follow your choice.
    </Body>
  );
}

function StatusLine({ state, label }: { state: "on" | "warn" | "off"; label: string }) {
  const color = state === "on" ? palette.verdigrisLt : state === "warn" ? palette.ember : palette.inkFaint;
  return (
    <View className="mb-3 flex-row items-center gap-2">
      <View className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      <Text className="font-sans-semibold text-[14px] leading-5 text-ink">{label}</Text>
    </View>
  );
}

function Heading({ children }: { children: string }) {
  return <Text className="mb-1 mt-5 font-sans-semibold text-[15px] leading-5 text-ink-bright">{children}</Text>;
}

function Body({ children }: { children: React.ReactNode }) {
  return <Text className="mb-3 font-sans text-[14px] leading-5 text-ink-soft">{children}</Text>;
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <View className="mb-2 flex-row gap-3">
      <Text className="w-4 font-sans-semibold text-[14px] leading-5 text-verdigris-lt">{n}</Text>
      <Text className="flex-1 font-sans text-[14px] leading-5 text-ink">{children}</Text>
    </View>
  );
}

function LinkButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={PRESSED_OPACITY}
      accessibilityRole="button"
      className="mb-2 min-h-11 justify-center self-start"
    >
      <Text className="font-sans-semibold text-[14px] leading-5 text-verdigris-lt">{label}</Text>
    </TouchableOpacity>
  );
}
