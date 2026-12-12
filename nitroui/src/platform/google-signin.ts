import {
  GoogleSignIn,
  type GoogleSession,
  type SignInResult,
} from "nitro-google-signin";

/**
 * `@react-native-google-signin/google-signin` subset used by the app
 * (`configure`, `hasPlayServices`, `signIn`, `signInSilently`,
 * `hasPreviousSignIn`, `getCurrentUser`, `getTokens`, `signOut`,
 * `revokeAccess`, `isSuccessResponse`), backed by `nitro-google-signin`.
 *
 * Shape mapping (so callers keep the RN response shape `{ type, data }`):
 * - RN `signIn()` (interactive picker) -> nitro `presentExplicitSignIn()`,
 *   the flow behind a "Sign in with Google" button.
 * - RN `signInSilently()` -> nitro `signIn()` (returning user only; iOS
 *   restores without UI, Android needs `enableAutoSelect` to skip the sheet).
 * - RN `hasPreviousSignIn()` -> nitro `getCurrentUser() !== undefined`.
 * - RN `hasPlayServices({ showPlayServicesUpdateDialog })` ->
 *   nitro `checkPlayServices(showResolutionDialog)` (always resolves on iOS).
 * - RN `getCurrentUser()` -> nitro `getCurrentUser()` session, with `email`
 *   normalised to `string | null` and the one-time `serverAuthCode` absent
 *   (nitro never returns it from `getCurrentUser()`).
 *
 * Behaviour gaps vs the RN library:
 * - Nitro `revokeAccess()` rejects with `SIGN_IN_REQUIRED` when nobody is
 *   signed in; every caller already swallows that (`catch(() => {})`).
 * - Nitro sign-in methods resolve `{ type: "cancelled" | "noSavedCredential" }`
 *   instead of rejecting on cancel — mapped to RN-style responses here.
 * - The web client ID normally comes from native config (`.env`
 *   `GOOGLE_WEB_CLIENT_ID` -> Android `default_web_client_id` / iOS
 *   `GIDServerClientID`); passing `webClientId` here only overrides it.
 */

export interface GoogleSigninUser {
  id: string;
  email: string;
  name?: string;
  givenName?: string;
  familyName?: string;
  photo?: string;
}

export interface GoogleSigninData {
  user: GoogleSigninUser;
  idToken: string | null;
  scopes: string[];
  serverAuthCode: string | null;
}

export type GoogleSigninSuccessResponse = { type: "success"; data: GoogleSigninData };
export type GoogleSigninResponse =
  | GoogleSigninSuccessResponse
  | { type: "cancelled"; data: null }
  | { type: "noSavedCredential"; data: null };

export function isSuccessResponse(
  response: GoogleSigninResponse,
): response is GoogleSigninSuccessResponse {
  return response.type === "success";
}

function toUser(session: GoogleSession): GoogleSigninUser {
  return {
    id: session.user.id,
    // RN typed email as a plain string; nitro makes it optional. Callers
    // that need a real email (Drive connect) get "" here rather than null.
    email: session.user.email ?? "",
    name: session.user.name,
    givenName: session.user.givenName,
    familyName: session.user.familyName,
    photo: session.user.photo,
  };
}

function toResponse(result: SignInResult): GoogleSigninResponse {
  if (result.type !== "success" || !result.session) {
    return { type: result.type === "cancelled" ? "cancelled" : "noSavedCredential", data: null };
  }
  return {
    type: "success",
    data: {
      user: toUser(result.session),
      idToken: result.session.idToken ?? null,
      scopes: result.session.scopes,
      serverAuthCode: result.session.serverAuthCode ?? null,
    },
  };
}

export interface GoogleSigninConfigureOptions {
  webClientId?: string;
  scopes?: string[];
  offlineAccess?: boolean;
}

export const GoogleSignin = {
  configure(options?: GoogleSigninConfigureOptions): void {
    GoogleSignIn.configure({
      webClientId: options?.webClientId || undefined,
      scopes: options?.scopes,
      requestOfflineAccess: options?.offlineAccess ?? false,
      // Closest match to RN's `signInSilently`: let the returning-user
      // `signIn()` finish without UI when exactly one account is authorized.
      // Only affects `signIn()`, not the interactive `presentExplicitSignIn()`.
      enableAutoSelect: true,
    });
  },

  async hasPlayServices(options?: { showPlayServicesUpdateDialog?: boolean }): Promise<boolean> {
    await GoogleSignIn.checkPlayServices(options?.showPlayServicesUpdateDialog ?? true);
    return true;
  },

  /** Interactive sign-in (account picker / consent). */
  async signIn(): Promise<GoogleSigninResponse> {
    return toResponse(await GoogleSignIn.presentExplicitSignIn());
  },

  /** Returning-user sign-in without an explicit picker where possible. */
  async signInSilently(): Promise<GoogleSigninResponse> {
    return toResponse(await GoogleSignIn.signIn());
  },

  hasPreviousSignIn(): boolean {
    return GoogleSignIn.getCurrentUser() !== undefined;
  },

  getCurrentUser(): { user: GoogleSigninUser; idToken: string | null; scopes: string[] } | null {
    const session = GoogleSignIn.getCurrentUser();
    if (!session) return null;
    return {
      user: {
        id: session.user.id,
        email: session.user.email ?? "",
        name: session.user.name,
        givenName: session.user.givenName,
        familyName: session.user.familyName,
        photo: session.user.photo,
      },
      idToken: session.idToken ?? null,
      scopes: session.scopes,
    };
  },

  async getTokens(): Promise<{ accessToken: string; idToken: string }> {
    return GoogleSignIn.getTokens();
  },

  async signOut(): Promise<void> {
    await GoogleSignIn.signOut();
  },

  async revokeAccess(): Promise<void> {
    await GoogleSignIn.revokeAccess();
  },
};
