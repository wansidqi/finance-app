import { fieldClass, hintClass, labelClass } from "@/components/silver/field-styles";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic, PRESSED_OPACITY } from "@/constants/motion";
import { palette } from "@/constants/palette";
import { Ionicons } from "@expo/vector-icons";
import { getServerSession, onServerSessionChange, ServerSession } from "@/local/server-session";
import { deleteAccount, signOut, signOutOtherDevices } from "@/services/server-auth";
import { useEffect, useState } from "react";
import { Alert, Text, TextInput, TouchableOpacity, View } from "react-native";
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
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      activeOpacity={PRESSED_OPACITY}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      className="min-h-11 flex-row items-center justify-between"
    >
      <Text className={`font-sans text-[15px] leading-5 ${danger ? "text-ember" : "text-ink"}`}>{label}</Text>
      {chevron ? <Ionicons name="chevron-forward" size={18} color={palette.inkSoft} /> : null}
    </TouchableOpacity>
  );
}

/**
 * Data server account on the Backup screen: who is signed in, sign out, delete account.
 * Moving data to the server and copying it back both act on this account.
 * Rendered as a cell in the Data server group (hairline above/below), not its own plate.
 */
export function ServerAccountCard() {
  const session = useServerSession();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");

  useEffect(() => {
    if (!session) {
      setDeleting(false);
      setConfirmEmail("");
    }
  }, [session]);

  const onSignOut = () => {
    Alert.alert("Sign out of the data server?", "Your server data stays on the server. This phone's own data is not affected.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: async () => {
          try {
            await signOut();
            setMessage(null);
            haptic.success();
          } catch (err: any) {
            // Refused sign-out (offline with unsynced changes) keeps the session.
            setMessage({ ok: false, text: err?.message ?? "Could not sign out." });
            haptic.error();
          }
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

  // Reached only via the type-to-confirm panel below (the Delete button stays
  // disabled until the typed email matches the signed-in account exactly).
  const doDeleteAccount = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await deleteAccount();
      haptic.success();
      Alert.alert("Account deleted", "Your account and its server data are gone.");
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message ?? "Could not delete the account." });
      haptic.error();
    } finally {
      setBusy(false);
    }
  };

  const rule = { borderBottomWidth: 1, borderBottomColor: palette.hairlineSoft };

  if (!session) {
    return (
      <View className="py-3.5" style={rule}>
        <Text className="font-sans text-[14px] leading-5 text-ink-soft">
          An account keeps your server data private to you. Needed for Server mode and to move data to or from the server.
        </Text>
        <View className="mt-3">
          <SignInForm />
        </View>
      </View>
    );
  }

  return (
    <View className="py-3.5" style={rule}>
      <Text className="font-sans-semibold text-[15px] leading-5 text-ink">Data server account</Text>
      <Text className="mt-1 font-sans text-[14px] leading-5 text-ink-soft">Signed in as {session.email}</Text>

      {deleting ? (
        <View className="mt-3">
          <Text className="font-sans-semibold text-[14px] leading-5 text-ember">Delete account and server data</Text>
          <Text className={hintClass}>
            This removes your account and all of its data from the server for good. Copy anything you want to keep back to this phone first.
          </Text>
          <Text className={hintClass}>
            Confirming asks you to sign in with Google again, freshly, before anything is deleted.
          </Text>
          <View className="mt-3">
            <Text className={labelClass}>Type your email to confirm</Text>
            <TextInput
              className={fieldClass}
              value={confirmEmail}
              onChangeText={setConfirmEmail}
              placeholder={session.email}
              placeholderTextColor={palette.inkFaint}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              editable={!busy}
              accessibilityLabel="Type your email to confirm deletion"
            />
          </View>
          <View className="mt-3.5 flex-row flex-wrap items-center gap-3">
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
      ) : (
        <View className="mt-2" style={busy ? { opacity: 0.45 } : undefined}>
          <AccountRow label="Sign out other devices" onPress={onSignOutOthers} disabled={busy} />
          <AccountRow label="Sign out" onPress={onSignOut} disabled={busy} />
          <AccountRow
            label="Delete account"
            danger
            onPress={() => {
              setConfirmEmail("");
              setDeleting(true);
            }}
            disabled={busy}
          />
        </View>
      )}

      {message ? (
        <Text className={`mt-2.5 font-sans text-[14px] leading-5 ${message.ok ? "text-ink" : "text-ember"}`}>{message.text}</Text>
      ) : null}
    </View>
  );
}
