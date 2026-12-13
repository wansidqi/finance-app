import { useEffect, useMemo, useRef, useState } from "react";
import { TapGestureRecognizer, TextInput, View } from "nitro-ui-renderer";
import { AppText } from "@/components/silver/app-text";
import { SilverButton } from "@/components/silver/silver-button";
import { SilverIcon } from "@/components/silver/silver-icon";
import { fieldBoxLayout, fieldBoxStyle, fieldLabelText, hintText } from "@/components/silver/field-styles";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import {
  getServerSession,
  onServerSessionChange,
  type ServerSession,
} from "@/local/server-session";
import { deleteAccount, signOut, signOutOtherDevices } from "@/services/server-auth";
import { SignInForm } from "./sign-in-form";

/** The phone's current server sign-in, kept in step with sign-in / sign-out anywhere in the app. */
export function useServerSession(): ServerSession | null {
  const [session, setSession] = useState<ServerSession | null>(getServerSession());
  useEffect(() => {
    setSession(getServerSession());
    return onServerSessionChange(setSession);
  }, []);
  return session;
}

/** One quiet action row in the account cell — opens a form (chevron) or acts at once. */
function AccountRow({
  label,
  onPress,
  disabled,
  danger,
  chevron,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  chevron?: boolean;
}) {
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
      layout={{ minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
      isUserInteractionEnabled={!disabled}
      gestureRecognizers={[tap]}
    >
      <AppText color={danger ? palette.ember : palette.ink} fontSize={15} lineHeight={20}>
        {label}
      </AppText>
      {chevron ? <SilverIcon name="chevron-forward" size={18} color={palette.inkSoft} /> : null}
    </View>
  );
}

/**
 * Data server account on the Backup screen: who is signed in, sign out, delete account.
 * Moving data to the server and copying it back both act on this account.
 * Rendered as a cell in the Data server group (hairline above/below), not its own plate.
 *
 * Pixel-exact port of mobile's server-account-card.tsx layout (44px action
 * rows, type-to-confirm panel in the shared field box). Renderer-forced
 * adaptations: mobile confirms sign-out and announces deletion with
 * Alert.alert; there is no Alert API in the renderer and an overlay modal
 * would anchor to the scroll content rather than the screen, so sign-out
 * confirms inline (same copy) and a completed delete reports through the
 * card's message line. The email field is the renderer's uncontrolled
 * TextInput, remounted empty each time the delete panel opens.
 */
export function ServerAccountCard() {
  const session = useServerSession();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [confirmNonce, setConfirmNonce] = useState(0);

  useEffect(() => {
    if (!session) {
      setDeleting(false);
      setConfirmingSignOut(false);
      setConfirmEmail("");
    }
  }, [session]);

  const doSignOut = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await signOut();
      setConfirmingSignOut(false);
      haptic.success();
    } catch (err: any) {
      // Refused sign-out (offline with unsynced changes) keeps the session.
      setMessage({ ok: false, text: err?.message ?? "Could not sign out." });
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  const onSignOutOthers = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const n = await signOutOtherDevices();
      setMessage({
        ok: true,
        text:
          n === 0
            ? "No other devices were signed in."
            : `Signed out ${n} other device${n === 1 ? "" : "s"}.`,
      });
      haptic.success();
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message ?? "Could not sign out other devices." });
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  // Reached only via the type-to-confirm panel below (the Delete button stays
  // disabled until the typed email matches the signed-in account exactly).
  const doDeleteAccount = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await deleteAccount();
      haptic.success();
      setMessage({ ok: true, text: "Account deleted. Your account and its server data are gone." });
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message ?? "Could not delete the account." });
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  if (!session) {
    return (
      <View layout={{ paddingVertical: 14 }}>
        <AppText color={palette.inkSoft} fontSize={14} lineHeight={20}>
          An account keeps your server data private to you. Needed for Server mode and to move data to or from the
          server.
        </AppText>
        <View layout={{ marginTop: 12 }}>
          <SignInForm />
        </View>
      </View>
    );
  }

  return (
    <View layout={{ paddingVertical: 14 }}>
      <AppText color={palette.ink} fontWeight="semibold" fontSize={15} lineHeight={20}>
        Data server account
      </AppText>
      <AppText color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }}>
        Signed in as {session.email}
      </AppText>

      {deleting ? (
        <View layout={{ marginTop: 12 }}>
          <AppText color={palette.ember} fontWeight="semibold" fontSize={14} lineHeight={20}>
            Delete account and server data
          </AppText>
          <AppText {...hintText()}>
            This removes your account and all of its data from the server for good. Copy anything you want to keep
            back to this phone first.
          </AppText>
          <AppText {...hintText()}>
            Confirming asks you to sign in with Google again, freshly, before anything is deleted.
          </AppText>
          <View layout={{ marginTop: 12 }}>
            <AppText {...fieldLabelText()}>Type your email to confirm</AppText>
            <View layout={fieldBoxLayout()} style={fieldBoxStyle()}>
              <TextInput
                key={`confirm-email-${confirmNonce}`}
                placeholder={session.email}
                isUserInteractionEnabled={!busy}
                layout={{ flex: 1 }}
                onTextChanged={(change) => setConfirmEmail(change.text)}
              />
            </View>
          </View>
          <View layout={{ marginTop: 14, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
            <SilverButton
              label="Delete account"
              variant="danger"
              onPress={doDeleteAccount}
              loading={busy}
              disabled={busy || confirmEmail.trim().toLowerCase() !== session.email.trim().toLowerCase()}
            />
            <SilverButton
              label="Cancel"
              variant="text"
              onPress={() => {
                setConfirmEmail("");
                setDeleting(false);
              }}
              disabled={busy}
            />
          </View>
        </View>
      ) : confirmingSignOut ? (
        <View layout={{ marginTop: 12 }}>
          <AppText color={palette.inkSoft} fontSize={14} lineHeight={20}>
            Sign out of the data server? Your server data stays on the server. This phone&apos;s own data is not
            affected.
          </AppText>
          <View layout={{ marginTop: 10, flexDirection: "row", alignItems: "center", gap: 12 }}>
            <SilverButton label="Sign out" variant="danger" onPress={doSignOut} loading={busy} disabled={busy} />
            <SilverButton
              label="Cancel"
              variant="text"
              onPress={() => setConfirmingSignOut(false)}
              disabled={busy}
            />
          </View>
        </View>
      ) : (
        <View layout={{ marginTop: 8 }} style={{ opacity: busy ? 0.45 : 1 }}>
          <AccountRow label="Sign out other devices" onPress={onSignOutOthers} disabled={busy} />
          <AccountRow label="Sign out" onPress={() => setConfirmingSignOut(true)} disabled={busy} />
          <AccountRow
            label="Delete account"
            danger
            onPress={() => {
              setConfirmEmail("");
              setConfirmNonce((n) => n + 1);
              setDeleting(true);
            }}
            disabled={busy}
          />
        </View>
      )}

      {message ? (
        <AppText
          color={message.ok ? palette.ink : palette.ember}
          fontSize={14}
          lineHeight={20}
          layout={{ marginTop: 10 }}
        >
          {message.text}
        </AppText>
      ) : null}
    </View>
  );
}
