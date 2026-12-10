import { fieldClass, hintClass, labelClass } from "@/components/silver/field-styles";
import { SilverButton } from "@/components/silver/silver-button";
import { haptic } from "@/constants/motion";
import { palette } from "@/constants/palette";
import {
  AuthOptions,
  getAuthOptions,
  register,
  requestSignInCode,
  signIn,
  signInWithCode,
} from "@/services/server-auth";
import { useEffect, useState } from "react";
import { Text, TextInput, View } from "react-native";

type Mode = "sign-in" | "register" | "code";

const MIN_PASSWORD = 8;

/**
 * Sign in to the data server: email + password, a new account, or a one-time email code
 * (sign in without the password). The email code option shows only when the server can send
 * email. Calls onSignedIn once a session is stored.
 */
export function SignInForm({ onSignedIn }: { onSignedIn?: (viaCode: boolean) => void }) {
  const [mode, setMode] = useState<Mode>("sign-in");
  const [options, setOptions] = useState<AuthOptions | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAuthOptions()
      .then(setOptions)
      .catch(() => setOptions(null));
  }, []);

  const switchTo = (next: Mode) => {
    setMode(next);
    setError(null);
    setPassword("");
    setCode("");
    setCodeSentTo(null);
  };

  const run = async (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      haptic.success();
      after?.();
    } catch (err: any) {
      haptic.error();
      setError(err?.message ?? "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };

  const trimmed = email.trim();
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);

  const onSubmitPassword = () => {
    if (!emailOk) return setError("Enter your email address.");
    if (mode === "register" && password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters for the password.`);
    if (password === "") return setError("Enter your password.");
    run(() => (mode === "register" ? register(trimmed, password) : signIn(trimmed, password)), () => onSignedIn?.(false));
  };

  const onSendCode = () => {
    if (!emailOk) return setError("Enter your email address.");
    run(() => requestSignInCode(trimmed), () => setCodeSentTo(trimmed));
  };

  const onSubmitCode = () => {
    if (!/^\d{6}$/.test(code.trim())) return setError("Enter the 6-digit code from the email.");
    run(() => signInWithCode(codeSentTo ?? trimmed, code.trim()), () => onSignedIn?.(true));
  };

  const title = mode === "register" ? "Create an account" : mode === "code" ? "Sign in with an email code" : "Sign in";

  return (
    <View>
      <Text className="font-sans-semibold text-[15px] leading-5 text-ink">{title}</Text>

      <Text className={`${labelClass} mt-3`}>Email</Text>
      <TextInput
        value={email}
        onChangeText={(t) => {
          setEmail(t);
          if (codeSentTo) setCodeSentTo(null);
        }}
        placeholder="you@example.com"
        placeholderTextColor={palette.inkFaint}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        keyboardType="email-address"
        textContentType="emailAddress"
        editable={!busy}
        className={fieldClass}
      />

      {mode !== "code" ? (
        <>
          <Text className={`${labelClass} mt-3`}>Password</Text>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder={mode === "register" ? `At least ${MIN_PASSWORD} characters` : ""}
            placeholderTextColor={palette.inkFaint}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            textContentType={mode === "register" ? "newPassword" : "password"}
            editable={!busy}
            onSubmitEditing={onSubmitPassword}
            className={fieldClass}
          />
          <View className="mt-4">
            <SilverButton
              label={mode === "register" ? "Create account" : "Sign in"}
              onPress={onSubmitPassword}
              loading={busy}
              disabled={busy}
              full
            />
          </View>
        </>
      ) : codeSentTo === null ? (
        <View className="mt-4">
          <SilverButton label="Email me a code" onPress={onSendCode} loading={busy} disabled={busy} full />
        </View>
      ) : (
        <>
          <Text className={hintClass}>
            If {codeSentTo} has an account, a 6-digit code is on its way. It works once, for 10 minutes.
          </Text>
          <Text className={`${labelClass} mt-3`}>Code</Text>
          <TextInput
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, "").slice(0, 6))}
            placeholder="123456"
            placeholderTextColor={palette.inkFaint}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            editable={!busy}
            onSubmitEditing={onSubmitCode}
            className={fieldClass}
          />
          <View className="mt-4 flex-row flex-wrap items-center gap-3">
            <SilverButton label="Sign in" onPress={onSubmitCode} loading={busy} disabled={busy} />
            <SilverButton label="Send a new code" variant="text" onPress={onSendCode} disabled={busy} />
          </View>
        </>
      )}

      {error ? (
        <Text className="mt-3 font-sans text-[14px] leading-5 text-ember" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}

      <View className="mt-3 items-start gap-1">
        {mode === "sign-in" && options?.email_code ? (
          <SilverButton label="Forgot the password? Sign in with an email code" variant="text" onPress={() => switchTo("code")} disabled={busy} />
        ) : null}
        {mode === "code" ? <SilverButton label="Use the password instead" variant="text" onPress={() => switchTo("sign-in")} disabled={busy} /> : null}
        {mode === "sign-in" && options?.registration !== false ? (
          <SilverButton label="No account yet? Create one" variant="text" onPress={() => switchTo("register")} disabled={busy} />
        ) : null}
        {mode === "register" ? <SilverButton label="Already have an account? Sign in" variant="text" onPress={() => switchTo("sign-in")} disabled={busy} /> : null}
      </View>
    </View>
  );
}
