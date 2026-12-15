import { DriveBackupFile } from "@/interface/backup";
import { GOOGLE_WEB_CLIENT_ID } from "@/local/env.generated";
import { GoogleSignin, isSuccessResponse } from "@/platform/google-signin";
import { Directory, File } from "@/platform/file-system";

// `drive.appdata` is the least-privilege scope that still lets us store
// backups: it grants access only to a hidden, per-app folder the user can't
// browse in the regular Drive UI (and other apps can't see), never general
// access to the rest of their Drive. Matches plan.md's "least-privilege
// permissions" principle.
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";

let configured = false;

/**
 * Configures Google Sign-In once (idempotent), shared by Drive backup and the
 * data-server Google sign-in: a web client ID is what makes sign-in return an
 * ID token, and the Drive scope rides along so Drive works on the same account.
 */
export function ensureGoogleConfigured() {
  if (configured) return;

  // NitroUI: the web client ID normally comes from native config
  // (`GOOGLE_WEB_CLIENT_ID` in .env -> Android `default_web_client_id` /
  // iOS `GIDServerClientID`), so the env vars are only an override/fallback
  // here. `configure` in the wrapper throws NOT_CONFIGURED if no client ID
  // is resolvable anywhere, which is the nitro-google-signin equivalent of
  // the Expo build's missing-var error.
  const webClientId =
    GOOGLE_WEB_CLIENT_ID || process.env.GOOGLE_WEB_CLIENT_ID || undefined;

  GoogleSignin.configure({
    webClientId,
    scopes: [DRIVE_SCOPE],
    offlineAccess: false,
  });
  configured = true;
}

export function isGoogleDriveConnected(): boolean {
  ensureGoogleConfigured();
  return GoogleSignin.hasPreviousSignIn();
}

export function getConnectedAccountEmail(): string | null {
  ensureGoogleConfigured();
  return GoogleSignin.getCurrentUser()?.user.email ?? null;
}

/** Opens the account picker / consent flow. Returns the connected account's email. */
export async function connectGoogleDrive(): Promise<string> {
  ensureGoogleConfigured();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const response = await GoogleSignin.signIn();
  if (!isSuccessResponse(response)) {
    throw new Error("Google sign-in was cancelled");
  }
  return response.data.user.email;
}

export async function disconnectGoogleDrive(): Promise<void> {
  ensureGoogleConfigured();
  await GoogleSignin.revokeAccess().catch(() => {
    // Revoke can fail if the grant was already revoked server-side (e.g. the
    // user removed access from their Google Account settings) — sign-out
    // below is what actually matters for local state.
  });
  await GoogleSignin.signOut();
}

async function getAccessToken(): Promise<string> {
  ensureGoogleConfigured();
  const { accessToken } = await GoogleSignin.getTokens();
  return accessToken;
}

function fileNameOf(file: File): string {
  // The nitro-ui-file-system adapter has no `File.name`; derive it from the URI.
  return decodeURIComponent(file.uri.split("/").pop() ?? "");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Uploads `file` into the app's hidden appDataFolder, returning the new Drive file ID. */
export async function uploadBackupFile(file: File, mimeType: string): Promise<string> {
  const accessToken = await getAccessToken();
  const base64Content = bytesToBase64(await file.bytes());
  const boundary = "finance-app-backup-boundary";
  const metadata = JSON.stringify({ name: fileNameOf(file), parents: ["appDataFolder"] });

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mimeType}\r\n` +
    `Content-Transfer-Encoding: base64\r\n\r\n${base64Content}\r\n` +
    `--${boundary}--`;

  const res = await fetch(`${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    throw new Error(`Drive upload failed (${res.status}): ${await res.text()}`);
  }
  const json = await res.json();
  return json.id as string;
}

/** Lists every backup file in the app's hidden appDataFolder, newest first. */
export async function listBackupFiles(): Promise<DriveBackupFile[]> {
  const accessToken = await getAccessToken();
  const params = new URLSearchParams({
    spaces: "appDataFolder",
    fields: "files(id,name,size,createdTime)",
    orderBy: "createdTime desc",
    pageSize: "100",
  });

  const res = await fetch(`${DRIVE_API}/files?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    throw new Error(`Drive list failed (${res.status}): ${await res.text()}`);
  }

  const json = await res.json();
  const files: { id: string; name: string; size?: string; createdTime: string }[] =
    json.files ?? [];

  return files.map((f) => ({
    driveFileId: f.id,
    filename: f.name,
    sizeBytes: Number(f.size ?? 0),
    createdAt: f.createdTime,
  }));
}

/** Downloads a Drive backup file directly to `destination` on disk. */
export async function downloadBackupFile(
  driveFileId: string,
  destination: File | Directory,
): Promise<File> {
  const accessToken = await getAccessToken();
  // The nitro-ui-file-system adapter has no `File.downloadFileAsync`, so this
  // goes through fetch: download the bytes and write them to the destination.
  // A Directory destination keeps Expo's behaviour of naming the file from
  // the URL's last segment (the Drive file id here — callers pass a File).
  const url = `${DRIVE_API}/files/${driveFileId}?alt=media`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) {
    throw new Error(`Drive download failed (${res.status}): ${await res.text()}`);
  }
  const target =
    destination instanceof File
      ? destination
      : new File(destination, decodeURIComponent(url.split("/").pop()?.split("?")[0] ?? "download"));
  await target.write(new Uint8Array(await res.arrayBuffer()));
  return target;
}

export async function deleteBackupFile(driveFileId: string): Promise<void> {
  const accessToken = await getAccessToken();
  const res = await fetch(`${DRIVE_API}/files/${driveFileId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Drive delete failed (${res.status}): ${await res.text()}`);
  }
}
