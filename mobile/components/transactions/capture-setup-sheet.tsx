import { Sheet } from "@/components/silver/sheet";
import { SheetHost } from "@/components/silver/sheet-host";
import { SilverButton } from "@/components/silver/silver-button";
import { PRESSED_OPACITY } from "@/constants/motion";
import { isServerMode } from "@/local/data-source";
import { palette } from "@/constants/palette";
import {
  CaptureHealth,
  captureHealth,
  captureMode,
  ListenerLog,
  listenerLog,
  markListenerGapSeen,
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
  const [log, setLog] = useState<ListenerLog | null>(listenerLog);
  const [reconnecting, setReconnecting] = useState(false);
  const enabled = health !== "no-access" && health !== "unsupported";

  // Access can be on while the system has dropped the listener, so check the real
  // connection, not just the setting. Re-checked while open and on coming back from settings.
  useEffect(() => {
    if (!visible) return;
    const refresh = () => {
      setHealth(captureHealth());
      setLog(listenerLog());
    };
    refresh();
    // Seeing the sheet is seeing the gap: the dot on the header button goes.
    markListenerGapSeen();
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
      setLog(listenerLog());
      setReconnecting(false);
    }, 2500);
  };

  const gap = log?.lastGap && Date.now() - log.lastGap.to.getTime() < GAP_SHOWN_MS ? log.lastGap : null;

  return (
    <View className="pb-2">
      <StatusLine
        state={health === "connected" ? "on" : health === "disconnected" ? "warn" : "off"}
        label={
          health === "connected"
            ? "Connected: payment alerts are being captured"
            : health === "disconnected"
              ? reconnecting
                ? "Reconnecting…"
                : "Not connected: access is on, but no alerts are arriving"
              : "Off"
        }
        detail={health === "connected" && log?.connectedAt ? `Android connected it ${when(log.connectedAt)}` : null}
      />
      {gap && health !== "disconnected" && (
        <View
          className="mb-3 rounded-[12px] px-3 py-2.5"
          style={{ borderWidth: 1, borderColor: palette.hairline, backgroundColor: palette.ground }}
          accessibilityRole="summary"
        >
          <Text className="font-sans-semibold text-[14px] leading-5 text-ink">Alerts were missed</Text>
          <Text className="mt-0.5 font-sans text-[13px] leading-5 text-ink-soft">
            {gap.from
              ? `Not connected ${span(gap.from, gap.to)}.`
              : `Not connected until ${when(gap.to)}, when the app reconnected it.`}{" "}
            Payments made in that time weren&apos;t captured; add them by hand.
          </Text>
        </View>
      )}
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
        {isServerMode()
          ? "In Server mode each alert is sent to your data server to be recorded as a transaction. "
          : "Alerts are read on this phone only and nothing is uploaded. "}
        Chats, emails and other notifications are ignored.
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

      <Heading>Before you start</Heading>
      <Body>
        You need iOS 17 or later (Settings, General, About) and your bank card added to Apple Wallet. Shortcuts
        finds this app&apos;s action once the app has been opened, which it now has.
      </Body>

      <Heading>Set it up once</Heading>
      <Step n={1}>Open Shortcuts and tap Automation at the bottom, then tap + (or New Automation).</Step>
      <Step n={2}>Scroll down the list and choose Transaction.</Step>
      <Step n={3}>Under Card, select the cards you pay with. Leave Merchant and Category as they are.</Step>
      <Step n={4}>
        Choose Run Immediately, not Run After Confirmation, or every payment waits for a tap. Then tap Next.
      </Step>
      <Step n={5}>Tap New Blank Automation, then Add Action. Search for Log Card Payment and tap it.</Step>
      <Step n={6}>
        Tap Amount and choose Shortcut Input. Then tap the blue Shortcut Input it puts there and change it to
        Amount. This is the step most often missed: left as Shortcut Input, the amount comes through empty.
      </Step>
      <Step n={7}>Do the same for Merchant (choose Merchant) and Card (choose Card or Pass).</Step>
      <Step n={8}>Tap Done.</Step>

      <View className="mt-3">
        <SilverButton label="Open Shortcuts" variant="primary" full onPress={() => Linking.openURL("shortcuts://")} />
      </View>

      <Heading>Check it works</Heading>
      <Body>
        Pay for something small with Apple Pay, then open this app. The payment is in Transactions, marked Auto.
      </Body>

      <Heading>If it doesn&apos;t work</Heading>
      <Body>
        Nothing shows up: open Shortcuts, Automation, and check the automation is there and set to Run
        Immediately.
      </Body>
      <Body>
        Log Card Payment isn&apos;t in the action search: close Shortcuts completely, open this app, then try
        again. Restarting the iPhone also helps.
      </Body>
      <Body>
        A payment appears with no amount or the wrong merchant: redo steps 6 and 7 so each field uses its own
        part of Shortcut Input.
      </Body>

      <Heading>What it covers</Heading>
      <Body>
        Only payments made with Apple Pay: tapping your phone or watch, or Apple Pay in apps and on websites.
        Maybank QR, DuitNow, FPX, online banking and e-wallet payments don&apos;t reach Shortcuts, so add those
        by hand.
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

/** A missed stretch stays listed this long after it ended. */
const GAP_SHOWN_MS = 7 * 24 * 60 * 60 * 1000;

const clock = (d: Date) => d.toLocaleTimeString("en-MY", { hour: "numeric", minute: "2-digit" }).toLowerCase();

function dayName(d: Date): string {
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(new Date()) - startOf(d)) / 86_400_000);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  return `on ${d.toLocaleDateString("en-MY", { day: "numeric", month: "short" })}`;
}

/** "at 2:52 pm today", "at 9:10 pm yesterday", "at 2:52 pm on 5 Dec". */
function when(d: Date): string {
  return `at ${clock(d)} ${dayName(d)}`;
}

/** "from 2:36 pm to 2:52 pm today", or with both days when they differ. */
function span(from: Date, to: Date): string {
  const sameDay = dayName(from) === dayName(to);
  return sameDay
    ? `from ${clock(from)} to ${clock(to)} ${dayName(to)}`
    : `from ${clock(from)} ${dayName(from)} to ${clock(to)} ${dayName(to)}`;
}

function StatusLine({
  state,
  label,
  detail,
}: {
  state: "on" | "warn" | "off";
  label: string;
  detail?: string | null;
}) {
  const color = state === "on" ? palette.verdigrisLt : state === "warn" ? palette.ember : palette.inkFaint;
  return (
    <View className="mb-3 flex-row gap-2">
      <View className="mt-1.5 h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
      <View className="flex-1">
        <Text className="font-sans-semibold text-[14px] leading-5 text-ink">{label}</Text>
        {detail ? <Text className="font-sans text-[13px] leading-5 text-ink-soft">{detail}</Text> : null}
      </View>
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
