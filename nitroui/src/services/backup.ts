import { BackupMetadataInterface, DriveBackupFile } from "@/interface/backup";
import {
  deleteBackupMetadata,
  getBackupHistory,
  getBackupSettings,
  recordBackupAttempt,
  updateBackupSettings,
} from "@/local/backup-service";
import { CURRENT_SCHEMA_VERSION, DB_NAME, checkpointWal, closeDb, getDb } from "@/local/db";
import Constants from "@/platform/constants";
import { Directory, File, Paths } from "@/platform/file-system";
import * as SQLite from "@/local/sqlite-adapter";
import {
  decryptBytes,
  encryptBytesAsync,
  generateIv,
  getOrCreateEncryptionKey,
  parseRecoveryKey,
} from "./backup-encryption";
import { formatBackupFilename, parseBackupFilename, selectStaleBackups } from "./backup-naming";
import {
  deleteBackupFile,
  downloadBackupFile,
  listBackupFiles,
  uploadBackupFile,
} from "./google-drive-client";

const APP_VERSION = Constants.expoConfig?.version ?? "0.0.0";
// Same signal `app.config.js` uses to pick the `.dev` Android package —
// reused here so dev-build backups get a distinct filename tag and never
// mix with preview/production backups in the shared Drive appDataFolder.
// (Generalised from the Expo build's exact package string to the `.dev`
// suffix, since the NitroUI build uses a different package name.)
const IS_DEV_BUILD = Constants.expoConfig?.android?.package?.endsWith(".dev") ?? false;

// Scratch space for snapshots/downloads in progress — cleared as each
// operation finishes, never relied on to persist across app restarts.
const SCRATCH_DIR = new Directory(Paths.cache, "backup-scratch");
// A single, overwritten-in-place safety copy of the pre-restore database —
// kept (not scratch) so a botched restore is still recoverable by hand.
const SAFETY_DIR = new Directory(Paths.document, "backup-safety");
const SAFETY_SNAPSHOT_NAME = "pre-restore-safety.sqlite";
// Same idea for "Copy server data to this device", kept apart so neither flow overwrites the other's copy.
const SERVER_COPY_SAFETY_NAME = "pre-server-copy-safety.sqlite";
// expo-sqlite's own `defaultDatabaseDirectory` returns a plain filesystem
// path (no `file://` scheme), which the new File/Directory API rejects as
// "URI is not absolute" — build the equivalent path ourselves instead,
// matching expo-sqlite's documented default location.
const SQLITE_DIR = new Directory(Paths.document, "SQLite");

async function ensureDir(dir: Directory) {
  if (!(await dir.exists())) await dir.create({ intermediates: true });
}

async function deleteQuietly(file: File) {
  try {
    if (await file.exists()) await file.delete();
  } catch {
    // best-effort cleanup — leaving a stray scratch file behind is harmless
  }
}

function liveDbFile(): File {
  return new File(SQLITE_DIR, DB_NAME);
}

/**
 * Flushes pending WAL writes and copies the live database into a fresh
 * snapshot file, so the rest of a backup/restore flow can work against a
 * stable copy instead of a file that could change mid-operation.
 */
async function createSnapshot(destination: Directory, filename: string): Promise<File> {
  await checkpointWal();
  await ensureDir(destination);

  const snapshot = new File(destination, filename);
  await deleteQuietly(snapshot);
  await liveDbFile().copy(snapshot);
  return snapshot;
}

/**
 * Keeps a restorable copy of the live database before "Copy server data to this device"
 * replaces it. Overwritten in place each time; recoverable by hand if the copy goes wrong.
 */
export async function createServerCopySafetySnapshot(): Promise<void> {
  await createSnapshot(SAFETY_DIR, SERVER_COPY_SAFETY_NAME);
}

/**
 * Saves a downloaded server export as JSON in the safety directory, before a
 * phone -> server replace overwrites the server. Returns the file name.
 */
export async function saveServerOverwriteSnapshot(exportJson: unknown): Promise<string> {
  await ensureDir(SAFETY_DIR);
  const name = `pre-server-overwrite-${Date.now()}.json`;
  const file = new File(SAFETY_DIR, name);
  await deleteQuietly(file);
  await file.write(JSON.stringify(exportJson));
  return name;
}

/**
 * Runs the full "Backup Now" flow: snapshot the live database, optionally
 * encrypt it, upload it to the app's hidden Drive folder, record the
 * attempt locally, and delete any older backups so exactly one remains.
 */
export async function backupNow(): Promise<BackupMetadataInterface> {
  const settings = await getBackupSettings();
  const now = new Date();
  const filename = formatBackupFilename(now, settings.encryption_enabled, IS_DEV_BUILD);

  let snapshot: File | null = null;
  let uploadFile: File | null = null;

  try {
    snapshot = await createSnapshot(SCRATCH_DIR, `snapshot-${Date.now()}.sqlite`);

    if (settings.encryption_enabled) {
      const key = await getOrCreateEncryptionKey();
      const iv = await generateIv();
      const encrypted = await encryptBytesAsync(await snapshot.bytes(), key, iv);
      uploadFile = new File(SCRATCH_DIR, filename);
      await deleteQuietly(uploadFile);
      await uploadFile.write(encrypted);
    } else {
      uploadFile = new File(SCRATCH_DIR, filename);
      await deleteQuietly(uploadFile);
      await snapshot.copy(uploadFile);
    }

    const driveFileId = await uploadBackupFile(
      uploadFile,
      settings.encryption_enabled ? "application/octet-stream" : "application/x-sqlite3",
    );

    const metadata = await recordBackupAttempt({
      drive_file_id: driveFileId,
      filename,
      schema_version: CURRENT_SCHEMA_VERSION,
      app_version: APP_VERSION,
      size_bytes: await uploadFile.size(),
      encrypted: settings.encryption_enabled,
      status: "SUCCESS",
      error_message: null,
    });

    await updateBackupSettings({
      last_backup_at: now.toISOString(),
      last_backup_status: "SUCCESS",
      last_backup_error: null,
    });

    await pruneRetention();
    return metadata;
  } catch (err: any) {
    const message = err?.message ?? "Backup failed";
    await recordBackupAttempt({
      drive_file_id: null,
      filename,
      schema_version: CURRENT_SCHEMA_VERSION,
      app_version: APP_VERSION,
      size_bytes: 0,
      encrypted: settings.encryption_enabled,
      status: "FAILED",
      error_message: message,
    });
    await updateBackupSettings({ last_backup_status: "FAILED", last_backup_error: message });
    throw err;
  } finally {
    if (snapshot) await deleteQuietly(snapshot);
    if (uploadFile) await deleteQuietly(uploadFile);
  }
}

/** Deletes every Drive backup (and its local metadata mirror) except the newest — the app only ever keeps one backup at a time. */
export async function pruneRetention(): Promise<void> {
  const driveFiles = await listBackupFiles();

  const candidates = driveFiles
    .map((f) => {
      const parsed = parseBackupFilename(f.filename);
      if (!parsed || parsed.isDev !== IS_DEV_BUILD) return null;
      return { id: f.driveFileId, createdAt: parsed.createdAt };
    })
    .filter((c): c is { id: string; createdAt: Date } => c !== null);

  const remove = selectStaleBackups(candidates);

  for (const driveFileId of remove) {
    await deleteBackupFile(driveFileId).catch(() => {});
  }

  const history = await getBackupHistory();
  for (const entry of history) {
    if (entry.drive_file_id && remove.includes(entry.drive_file_id)) {
      await deleteBackupMetadata(entry.id);
    }
  }
}

/** True only in the development build — gates the cross-environment restore tools. */
export const CAN_RESTORE_OTHER_ENVIRONMENTS = IS_DEV_BUILD;

/**
 * Lists this environment's Drive backups only — a dev build never shows/restores preview/production backups sharing the same Drive appDataFolder, or vice versa.
 * Exception: a development build may pass `includeOtherEnvironments` to also see
 * preview/production backups (the flag is ignored in every other build).
 */
export async function listAvailableBackups(
  includeOtherEnvironments = false,
): Promise<DriveBackupFile[]> {
  const showAll = includeOtherEnvironments && CAN_RESTORE_OTHER_ENVIRONMENTS;
  const driveFiles = await listBackupFiles();
  return driveFiles.filter((f) => {
    const parsed = parseBackupFilename(f.filename);
    return parsed != null && (showAll || parsed.isDev === IS_DEV_BUILD);
  });
}

/**
 * Downloads, decrypts (if needed), and validates a Drive backup, then
 * replaces the live database with it. A safety snapshot of the
 * pre-restore database is kept at a fixed path so a bad restore is still
 * recoverable by hand. Throws (without touching the live database) if the
 * backup fails integrity validation or needs a newer app version than is
 * currently installed.
 */
export async function restoreFromBackup(
  driveFileId: string,
  options: { recoveryKeyHex?: string } = {},
): Promise<void> {
  await ensureDir(SCRATCH_DIR);

  const downloadTarget = new File(SCRATCH_DIR, `restore-download-${Date.now()}`);
  await deleteQuietly(downloadTarget);

  let decryptedFile: File | null = null;
  let candidateInDbDir: File | null = null;

  try {
    const downloaded = await downloadBackupFile(driveFileId, downloadTarget);

    const driveFiles = await listBackupFiles();
    const matchedFilename = driveFiles.find((f) => f.driveFileId === driveFileId)?.filename ?? "";
    const parsed = parseBackupFilename(matchedFilename);
    const encrypted = parsed?.encrypted ?? false;

    // Cross-environment restore (dev build restoring a preview/production
    // backup) is dev-only, and decrypts with a one-off key that is never
    // saved, so this install's own backup key stays untouched.
    const isOtherEnvironment = parsed != null && parsed.isDev !== IS_DEV_BUILD;
    if (isOtherEnvironment && !CAN_RESTORE_OTHER_ENVIRONMENTS) {
      throw new Error("This backup belongs to a different app environment and can't be restored here.");
    }
    if (isOtherEnvironment && encrypted && !options.recoveryKeyHex) {
      throw new Error("Enter the recovery key from the app that created this backup.");
    }

    const rawBytes = await downloaded.bytes();
    let plainBytes = rawBytes;
    if (encrypted) {
      const key =
        isOtherEnvironment && options.recoveryKeyHex
          ? parseRecoveryKey(options.recoveryKeyHex)
          : await getOrCreateEncryptionKey();
      plainBytes = decryptBytes(rawBytes, key);
    }

    decryptedFile = new File(SCRATCH_DIR, `restore-decrypted-${Date.now()}.sqlite`);
    await deleteQuietly(decryptedFile);
    await decryptedFile.write(plainBytes);

    // Validate as a real SQLite connection — must live in expo-sqlite's own
    // database directory for openDatabaseAsync to find it by name.
    candidateInDbDir = new File(SQLITE_DIR, "restore-candidate.db");
    await deleteQuietly(candidateInDbDir);
    await decryptedFile.copy(candidateInDbDir);

    const candidateDb = await SQLite.openDatabaseAsync("restore-candidate.db");
    let schemaVersion: number;
    try {
      let integrity: { integrity_check: string } | null;
      try {
        integrity = await candidateDb.getFirstAsync<{ integrity_check: string }>(
          "PRAGMA integrity_check",
        );
      } catch {
        // expo-sqlite can't even parse the file as SQLite — the classic
        // cause is a wrong encryption key turning it into random bytes.
        throw new Error(
          encrypted
            ? "Couldn't decrypt this backup. If it was made on a different device (or after reinstalling), import that device's recovery key first — Backup & Restore → View / Import Recovery Key — then try again."
            : "This backup file is corrupted and can't be read.",
        );
      }
      if (!integrity || integrity.integrity_check !== "ok") {
        throw new Error("This backup failed integrity validation — it may be corrupted.");
      }
      const versionRow = await candidateDb.getFirstAsync<{ user_version: number }>(
        "PRAGMA user_version",
      );
      schemaVersion = versionRow?.user_version ?? 0;
    } finally {
      await candidateDb.closeAsync();
    }

    if (schemaVersion > CURRENT_SCHEMA_VERSION) {
      throw new Error(
        `This backup needs a newer app version (schema v${schemaVersion}) than is currently installed (v${CURRENT_SCHEMA_VERSION}). Update the app before restoring it.`,
      );
    }

    // Everything validated — keep a safety copy of what's about to be
    // overwritten before touching the live file.
    await ensureDir(SAFETY_DIR);
    await createSnapshot(SAFETY_DIR, SAFETY_SNAPSHOT_NAME);

    await closeDb();
    for (const suffix of ["", "-wal", "-shm"]) {
      await deleteQuietly(new File(SQLITE_DIR, `${DB_NAME}${suffix}`));
    }
    await candidateInDbDir.copy(liveDbFile());

    // Reopens with the restored file — SCHEMA (idempotent CREATE TABLE IF
    // NOT EXISTS) plus migrate() bring an older backup's schema current.
    await getDb();
  } finally {
    await deleteQuietly(downloadTarget);
    if (decryptedFile) await deleteQuietly(decryptedFile);
    if (candidateInDbDir) await deleteQuietly(candidateInDbDir);
  }
}
