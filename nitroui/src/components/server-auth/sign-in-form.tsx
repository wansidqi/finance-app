import { useEffect, useMemo, useRef, useState } from "react";
import {
  GestureRecognizerState,
  LongPressGestureRecognizer,
  TapGestureRecognizer,
  View,
  type ViewRef,
} from "nitro-ui-renderer";
import { useMotionValue, useMotionValueEvent } from "nitro-motion/react";
import { SvgXml } from "nitro-ui-svg";
import { AppText } from "@/components/silver/app-text";
import { haptic, linear } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { signInWithGoogle } from "@/services/server-auth";

/**
 * The multicolor "G" at Google's official paths and colors, drawn at 20dp.
 * The mark itself is left untouched — the button around it is what is themed.
 * Rendered through SvgXml without a tintColor so the path fills keep their
 * official colours. No width/height attributes on the <svg> (the SilverIcon
 * pattern): SvgXml takes those as raw pixels and they override the layout
 * size, which rendered the G at ~8px instead of 20dp.
 */
const GOOGLE_G_XML =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">' +
  '<path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z"/>' +
  '<path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z"/>' +
  '<path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238A11.91 11.91 0 0 1 24 36c-5.222 0-9.618-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z"/>' +
  '<path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303a12.04 12.04 0 0 1-4.087 5.571l.003-.002 6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z"/>' +
  "</svg>";

function GoogleG() {
  return <SvgXml xml={GOOGLE_G_XML} layout={{ width: 20, height: 20 }} />;
}

/** 270° arc in Google's button grey; spun by BusySpinner below. */
const SPINNER_XML =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">' +
  '<path d="M 24 5 A 19 19 0 1 1 5 24" fill="none" stroke="#5F6368" stroke-width="5" stroke-linecap="round"/>' +
  "</svg>";

/** Rotating arc spinner filling the same fixed 20dp slot as the G. */
function BusySpinner() {
  const ref = useRef<ViewRef>(null);
  const angle = useMotionValue(0);
  useMotionValueEvent(angle, "change", (v) => {
    ref.current?.setRotation(v);
  });
  useEffect(() => {
    let live = true;
    const spin = async () => {
      while (live) {
        angle.set(0);
        const finished = await angle.animateTo(360, { durationMs: 900, easing: linear }).finished;
        if (!finished || !live) break;
      }
    };
    void spin();
    return () => {
      live = false;
      angle.stop();
    };
  }, [angle]);
  return (
    <View ref={ref} layout={{ width: 20, height: 20 }}>
      <SvgXml xml={SPINNER_XML} layout={{ width: 20, height: 20 }} />
    </View>
  );
}

/**
 * Sign in to the data server with Google. Calls onSignedIn once a session is stored.
 * `centered` for the full-screen gate (the button holds its natural width in
 * the card); the Backup cell keeps the full-width row.
 *
 * Pixel-exact port of mobile's SignInForm: the custom white Google button
 * (white ground, #DADCE0 edge, charcoal label, untouched multicolor G,
 * official wording) in the app's geometry — the same 52px height and 16px
 * radius as the silver buttons, with a soft lifted shadow and a real
 * pressed state (#F1F3F4 ground, 0.98 scale). Renderer adaptations: there
 * is no ActivityIndicator, so the busy state shows a rotating arc spinner
 * in the fixed 20dp G slot (the label still reads "Signing in…", so nothing
 * jumps); pressed feedback comes from a zero-duration LongPress
 * recognizer toggling state, as in IconButton.
 */
function GoogleSignInButton({
  busy,
  centered,
  onPress,
}: {
  busy: boolean;
  centered?: boolean;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);
  const latest = useRef({ onPress, busy });
  latest.current = { onPress, busy };

  const tap = useMemo(() => {
    const recognizer = new TapGestureRecognizer();
    recognizer.onTap = () => {
      if (!latest.current.busy) latest.current.onPress();
    };
    return recognizer;
  }, []);

  const press = useMemo(() => {
    const recognizer = new LongPressGestureRecognizer();
    recognizer.minimumPressDuration = 0;
    recognizer.onLongPress = (gesture) => {
      if (gesture.state === GestureRecognizerState.Began) {
        if (!latest.current.busy) setPressed(true);
      } else if (
        gesture.state === GestureRecognizerState.Ended ||
        gesture.state === GestureRecognizerState.Cancelled
      ) {
        setPressed(false);
      }
    };
    return recognizer;
  }, []);

  const isPressed = pressed && !busy;

  return (
    <View
      isUserInteractionEnabled={!busy}
      layout={{
        minHeight: 52,
        width: "100%",
        maxWidth: centered ? 312 : undefined,
        alignSelf: centered ? "center" : undefined,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        paddingHorizontal: 20,
        borderWidth: 1,
      }}
      style={{
        background: isPressed ? "#F1F3F4" : "#FFFFFF",
        borderColor: "#DADCE0",
        cornerRadius: 16,
        opacity: busy ? 0.85 : 1,
        scale: isPressed ? 0.98 : 1,
        boxShadow: [{ offsetX: 0, offsetY: 6, blurRadius: 10, color: "rgba(0,0,0,0.28)" }],
      }}
      gestureRecognizers={[tap, press]}
    >
      {/* Fixed 20dp slot: the busy spinner takes the G's place without the label jumping. */}
      <View layout={{ width: 20, height: 20, alignItems: "center", justifyContent: "center" }}>
        {busy ? <BusySpinner /> : <GoogleG />}
      </View>
      <AppText color="#1F1F1F" fontWeight="semibold" fontSize={15} lineHeight={20} numberOfLines={1}>
        {busy ? "Signing in…" : "Sign in with Google"}
      </AppText>
    </View>
  );
}

export function SignInForm({
  onSignedIn,
  centered,
}: {
  onSignedIn?: () => void;
  centered?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onGoogle = async () => {
    if (busy) return;
    haptic.select();
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
      haptic.success();
      onSignedIn?.();
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View layout={centered ? { alignItems: "center" } : undefined}>
      <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20}>
        Sign in
      </AppText>
      <View layout={{ marginTop: 16, width: "100%" }}>
        <GoogleSignInButton busy={busy} centered={centered} onPress={onGoogle} />
      </View>
      {error ? (
        <AppText
          color={palette.ember}
          fontSize={14}
          lineHeight={20}
          layout={{ marginTop: 12 }}
          textAlign={centered ? "center" : undefined}
        >
          {error}
        </AppText>
      ) : null}
    </View>
  );
}
