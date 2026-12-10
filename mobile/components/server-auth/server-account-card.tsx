import { fieldClass, hintClass, labelClass } from "@/components/silver/field-styles";
import { Plate } from "@/components/silver/plate";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { getServerSession, onServerSessionChange, ServerSession } from "@/local/server-session";
import { changePassword, deleteAccount, signOut, signOutOtherDevices } from "@/services/server-auth";
import { useEffect, useState } from "react";
import { Alert, Text, TextInput, View } from "react-native";
import { SignInForm } from "./sign-in-form";

/** The phone's current server sign-in, kept in step with sign-in / sign-out anywhere in the app. */
export function useServerSession(): ServerSession | null {
  const [session, setSession] = useState(getServerSession());
  useEffect(() => {
    setSession(getServerSession());
    return onServerSessionChange(setSession);
  }, []);
  return session;
}

/**
 * Data server account on the Backup screen: who is signed in, sign out, change password.
 * Moving data to the server and copying it back both act on this account.
 */
export function ServerAccountCard() {
  const session = useServerSession();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [changing, setChanging] = useState(false);
  const [viaCode, setViaCode] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");

  useEffect(() => {
    if (!session) {
      setChanging(false);
      setViaCode(false);
      setDeleting(false);
      setDeletePassword("");
    }
  }, [session]);

  const onSignOut = () => {
    Alert.alert("Sign out of the data server?", "Your server data stays on the server. This phone's own data is not affected.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: async () => {
          await signOut();
          setMessage(null);
          haptic.success();
        },
      },
    ]);
  };

  const onSignOutOthers = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const n = await signOutOtherDevices();
      setMessage({ ok: true, text: n === 0 ? "No other devices were signed in." : `Signed out ${n} other device${n === 1 ? "" : "s"}.` });
      haptic.success();
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message ?? "Could not sign out other devices." });
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  const onChangePassword = async () => {
    if (next.length < 8) {
      setMessage({ ok: false, text: "Use at least 8 characters for the new password." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await changePassword(current, next);
      setChanging(false);
      setCurrent("");
      setNext("");
      setViaCode(false);
      setMessage({ ok: true, text: "Password changed. Other devices were signed out." });
      haptic.success();
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message ?? "Could not change the password." });
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  const onDeleteAccount = () => {
    Alert.alert(
      "Delete this account?",
      "This permanently deletes your account and everything stored under it on the data server: accounts, transactions, receipts, documents, goals and reminders. It cannot be undone. This phone's own data is not affected.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete everything",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            setMessage(null);
            try {
              await deleteAccount(deletePassword);
              haptic.success();
              Alert.alert("Account deleted", "Your account and its server data are gone.");
            } catch (err: any) {
              setMessage({ ok: false, text: err?.message ?? "Could not delete the account." });
              haptic.error();
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  if (!session) {
    return (
      <Plate className="mt-4">
        <Text className="mb-1 font-sans text-[14px] leading-5 text-ink-soft">
          An account keeps your server data private to you. Needed for Server mode and to move data to or from the server.
        </Text>
        <View className="mt-2">
          <SignInForm onSignedIn={(code) => setViaCode(code)} />
        </View>
      </Plate>
    );
  }

  return (
    <Plate className="mt-4">
      <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Data server account</Text>
      <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft">Signed in as {session.email}</Text>

      {viaCode && !changing ? (
        <Text className={hintClass}>Signed in with an email code. You can set a new password now without the old one.</Text>
      ) : null}

      {deleting ? (
        <View className="mt-3">
          <Text className="font-sans-semibold text-[14px] leading-5 text-ember">Delete account and server data</Text>
          <Text className={hintClass}>
            This removes your account and all of its data from the server for good. Copy anything you want to keep back to this phone first.
          </Text>
          <Text className={`${labelClass} mt-3`}>Your password{viaCode ? " (leave empty if you just signed in with a code)" : ""}</Text>
          <TextInput
            value={deletePassword}
            onChangeText={setDeletePassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            placeholderTextColor={palette.inkFaint}
            editable={!busy}
            className={fieldClass}
          />
          <View className="mt-4 flex-row flex-wrap items-center gap-3">
            <SilverButton label="Delete account" variant="danger" onPress={onDeleteAccount} loading={busy} disabled={busy} />
            <SilverButton
              label="Cancel"
              variant="text"
              onPress={() => {
                setDeleting(false);
                setDeletePassword("");
              }}
              disabled={busy}
            />
          </View>
        </View>
      ) : changing ? (
        <View className="mt-3">
          <Text className={labelClass}>Current password{viaCode ? " (leave empty if you forgot it)" : ""}</Text>
          <TextInput
            value={current}
            onChangeText={setCurrent}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            placeholderTextColor={palette.inkFaint}
            editable={!busy}
            className={fieldClass}
          />
          <Text className={`${labelClass} mt-3`}>New password</Text>
          <TextInput
            value={next}
            onChangeText={setNext}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            placeholder="At least 8 characters"
            placeholderTextColor={palette.inkFaint}
            editable={!busy}
            className={fieldClass}
          />
          <View className="mt-4 flex-row flex-wrap items-center gap-3">
            <SilverButton label="Save password" onPress={onChangePassword} loading={busy} disabled={busy} />
            <SilverButton
              label="Cancel"
              variant="text"
              onPress={() => {
                setChanging(false);
                setCurrent("");
                setNext("");
              }}
              disabled={busy}
            />
          </View>
        </View>
      ) : (
        <View className="mt-4 flex-row flex-wrap items-center gap-3">
          <SilverButton label="Change password" variant="secondary" onPress={() => setChanging(true)} disabled={busy} />
          <SilverButton label="Sign out" variant="danger" onPress={onSignOut} disabled={busy} />
          <SilverButton label="Sign out other devices" variant="text" onPress={onSignOutOthers} disabled={busy} />
          <SilverButton label="Delete account" variant="text" onPress={() => setDeleting(true)} disabled={busy} />
        </View>
      )}

      {message ? (
        <Text className={`mt-3 font-sans text-[14px] leading-5 ${message.ok ? "text-ink" : "text-ember"}`}>{message.text}</Text>
      ) : null}
    </Plate>
  );
}
