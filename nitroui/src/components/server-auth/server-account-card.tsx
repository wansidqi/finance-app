import { useEffect, useState } from "react";
import { Text, TextInput, View } from "nitro-ui-renderer";
import { SilverButton } from "@/components/silver/silver-button";
import { fieldLabelText } from "@/components/silver/field-styles";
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

/**
 * Data server account on the Backup screen: who is signed in, sign out, delete account.
 * Moving data to the server and copying it back both act on this account.
 * Rendered as a cell in the Data server group (hairline above/below), not its own plate.
 *
 * Port note: simplified for NitroUI — no `Alert.alert` (sign-out confirms
 * inline with a second row), no touchable rows/chevrons (SilverButton text
 * variant), and the type-to-confirm email field uses the renderer's
 * UNCONTROLLED TextInput (`onTextChanged` commits to state; no controlled
 * `value`, and no font/color/placeholder-color props exist on it). Copy and
 * flow otherwise mirror mobile's server-account-card.tsx.
 *
 * Not yet rendered anywhere in nitroui (BackupScreen wiring is outside this
 * port's ownership); exported for that follow-up.
 */
export function ServerAccountCard() {
  const session = useServerSession();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");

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
        <Text color={palette.inkSoft} fontSize={14} lineHeight={20}>
          An account keeps your server data private to you. Needed for Server mode and to move data to or from the
          server.
        </Text>
        <View layout={{ marginTop: 12 }}>
          <SignInForm />
        </View>
      </View>
    );
  }

  return (
    <View layout={{ paddingVertical: 14 }}>
      <Text color={palette.ink} fontSize={15} lineHeight={20} fontWeight="semibold">
        Data server account
      </Text>
      <Text color={palette.inkSoft} fontSize={14} lineHeight={20} layout={{ marginTop: 4 }}>
        Signed in as {session.email}
      </Text>

      {deleting ? (
        <View layout={{ marginTop: 12 }}>
          <Text color={palette.ember} fontSize={14} lineHeight={20} fontWeight="semibold">
            Delete account and server data
          </Text>
          <Text color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
            This removes your account and all of its data from the server for good. Copy anything you want to keep
            back to this phone first.
          </Text>
          <Text color={palette.inkSoft} fontSize={12} lineHeight={16} layout={{ marginTop: 6 }}>
            Confirming asks you to sign in with Google again, freshly, before anything is deleted.
          </Text>
          <View layout={{ marginTop: 12 }}>
            <Text {...fieldLabelText()}>Type your email to confirm</Text>
            <TextInput
              placeholder={session.email}
              isUserInteractionEnabled={!busy}
              onTextChanged={(change) => setConfirmEmail(change.text)}
            />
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
          <Text color={palette.inkSoft} fontSize={14} lineHeight={20}>
            Sign out of the data server? Your server data stays on the server. This phone&apos;s own data is not
            affected.
          </Text>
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
          <SilverButton
            label="Sign out other devices"
            variant="text"
            onPress={onSignOutOthers}
            disabled={busy}
          />
          <SilverButton
            label="Sign out"
            variant="text"
            onPress={() => setConfirmingSignOut(true)}
            disabled={busy}
          />
          <SilverButton
            label="Delete account"
            variant="text"
            onPress={() => {
              setConfirmEmail("");
              setDeleting(true);
            }}
            disabled={busy}
          />
        </View>
      )}

      {message ? (
        <Text
          color={message.ok ? palette.ink : palette.ember}
          fontSize={14}
          lineHeight={20}
          layout={{ marginTop: 10 }}
        >
          {message.text}
        </Text>
      ) : null}
    </View>
  );
}
