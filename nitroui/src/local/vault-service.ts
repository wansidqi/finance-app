import { VaultDocumentInterface } from "@/interface/document-vault";
import { base64ToBytes } from "@/services/base64";
import { Directory, File, Paths } from "@/platform/file-system";
import { getDb } from "./db";
import * as remote from "./remote/vault";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import { enqueueOp } from "./sync-outbox";

const META_COLUMNS =
  "id, name, file_name, mime_type, size_bytes, expiry_date, note, folder, created_at, updated_at";

export async function getAllDocumentsFromMirror(): Promise<VaultDocumentInterface[]> {
  const db = await getDb();
  return db.getAllAsync<VaultDocumentInterface>(
    `SELECT ${META_COLUMNS} FROM vault_documents ORDER BY created_at DESC, id DESC`,
  );
}

export async function getAllDocuments(): Promise<VaultDocumentInterface[]> {
  try {
    return await remote.getAllDocuments();
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
  }
  return getAllDocumentsFromMirror();
}

export type PreparedVaultFile = { uri: string; mime_type: string; file_name: string };

const CACHE_DIR_NAME = "vault-document-view";

async function ensureCacheDir(): Promise<Directory> {
  const dir = new Directory(Paths.cache, CACHE_DIR_NAME);
  await dir.create({ intermediates: true });
  return dir;
}

function cacheFileFor(dir: Directory, doc: Pick<VaultDocumentInterface, "id" | "file_name">): File {
  return new File(dir, `${doc.id}-${doc.file_name}`);
}

async function isCacheValid(file: File, doc: VaultDocumentInterface): Promise<boolean> {
  try {
    return (await file.exists()) && (await file.size()) === Number(doc.size_bytes);
  } catch {
    return false;
  }
}

function toBytes(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Uint8Array(0);
}

/** Compare local (SQLite 'YYYY-MM-DD HH:MM:SS') and server (ISO) stamps at second precision. */
function stampDigits(value?: string | null): string {
  return value ? value.replace(/\D/g, "").slice(0, 14) : "";
}

function stampsMatch(local?: string | null, server?: string | null): boolean {
  if (!local || !server) return true;
  const a = stampDigits(local);
  const b = stampDigits(server);
  return a === "" || b === "" || a === b;
}

interface LocalFileRow {
  mime_type: string;
  file_name: string;
  size_bytes: number;
  data: unknown;
  updated_at?: string | null;
}

async function localFileRow(id: number): Promise<LocalFileRow | null> {
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<LocalFileRow>(
      "SELECT mime_type, file_name, size_bytes, data, updated_at FROM vault_documents WHERE id = ?",
      id,
    );
    return row ?? null;
  } catch {
    return null;
  }
}

function localRowMatches(doc: VaultDocumentInterface, row: LocalFileRow): boolean {
  if (row.file_name !== doc.file_name || row.mime_type !== doc.mime_type) return false;
  if (Number(row.size_bytes) !== Number(doc.size_bytes)) return false;
  if (!stampsMatch(row.updated_at, doc.updated_at)) return false;
  return toBytes(row.data).byteLength === Number(doc.size_bytes);
}

/**
 * Prepares a local file URI for preview/download, preferring local data:
 * 1. an already-cached file whose size matches the document metadata;
 * 2. the SQLite mirror's bytes when the mirror row matches the document;
 * 3. a native binary download from GET /api/vault/:id/file straight into the cache file.
 * Returns null when no bytes are available (e.g. offline with no mirror copy).
 */
export async function prepareVaultDocumentFile(doc: VaultDocumentInterface): Promise<PreparedVaultFile | null> {
  const dir = await ensureCacheDir();
  const file = cacheFileFor(dir, doc);
  if (await isCacheValid(file, doc)) {
    return { uri: file.uri, mime_type: doc.mime_type, file_name: doc.file_name };
  }

  let local: LocalFileRow | null = null;
  try {
    local = await localFileRow(doc.id);
  } catch {
    local = null;
  }
  if (local && localRowMatches(doc, local)) {
    try {
      await file.write(toBytes(local.data));
      return { uri: file.uri, mime_type: doc.mime_type, file_name: doc.file_name };
    } catch {
      // Fall through to the server download if the local write failed.
    }
  }

  try {
    const downloaded = await remote.downloadVaultDocumentFile(doc.id, file.uri);
    if (!downloaded) return null;
    return { uri: file.uri, mime_type: downloaded.mimeType ?? doc.mime_type, file_name: doc.file_name };
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
    return null;
  }
}

/** Copies a freshly picked file (add/replace) into the cache so the next preview needs no download. */
export async function rememberVaultDocumentFile(doc: VaultDocumentInterface, sourceUri: string): Promise<void> {
  let dir: Directory;
  try {
    dir = await ensureCacheDir();
  } catch {
    return;
  }
  const file = cacheFileFor(dir, doc);
  try {
    await new File(sourceUri).copy(file);
  } catch {
    // Source wasn't a readable file:// URI (or copy failed): drop any stale cache entry for this path.
    await file.delete().catch(() => undefined);
  }
}

/**
 * Server mode: try the server first. Offline, store the document locally and
 * queue the upload — the queued payload carries the same base64 bytes that were
 * picked (read natively), and on flush the server dedups on the client UUID.
 */
export async function addVaultDocument(data: {
  name: string;
  file_name: string;
  mime_type: string;
  /** Base64 of the picked file's bytes. */
  data: string;
  expiry_date?: string | null;
  note?: string | null;
  folder?: string | null;
}): Promise<VaultDocumentInterface> {
  try {
    return await remote.addVaultDocument(data);
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
    const created = await addVaultDocumentLocal({ ...data, bytes: base64ToBytes(data.data) });
    await enqueueOp("createVaultDocument", {
      name: created.name,
      file_name: created.file_name,
      mime_type: created.mime_type,
      data: data.data,
      expiry_date: created.expiry_date,
      note: created.note,
      folder: created.folder,
      localDocumentId: created.id,
    });
    return created;
  }
}

async function addVaultDocumentLocal(data: {
  name: string;
  file_name: string;
  mime_type: string;
  bytes: Uint8Array;
  expiry_date?: string | null;
  note?: string | null;
  folder?: string | null;
}): Promise<VaultDocumentInterface> {
  const db = await getDb();
  // `category` predates a UI simplification (search replaced category
  // browsing/filtering) but the column is still NOT NULL — kept as a
  // constant rather than migrating the column away.
  const result = await db.runAsync(
    `INSERT INTO vault_documents (category, name, file_name, mime_type, size_bytes, data, expiry_date, note, folder)
     VALUES ('document', ?, ?, ?, ?, ?, ?, ?, ?)`,
    data.name,
    data.file_name,
    data.mime_type,
    data.bytes.byteLength,
    data.bytes,
    data.expiry_date ?? null,
    data.note ?? null,
    data.folder ?? null,
  );

  const row = await db.getFirstAsync<VaultDocumentInterface>(
    `SELECT ${META_COLUMNS} FROM vault_documents WHERE id = ?`,
    result.lastInsertRowId,
  );
  if (!row) throw new Error("failed to load created document");
  return row;
}

export async function updateVaultDocument(
  id: number,
  data: {
    name: string;
    expiry_date?: string | null;
    note?: string | null;
    folder?: string | null;
    file?: { file_name: string; mime_type: string; data: string } | null;
  },
): Promise<VaultDocumentInterface> {
  try {
    return await remote.updateVaultDocument(id, data);
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
    const updated = await updateVaultDocumentLocal(id, {
      name: data.name,
      expiry_date: data.expiry_date,
      note: data.note,
      folder: data.folder,
      file: data.file
        ? { file_name: data.file.file_name, mime_type: data.file.mime_type, bytes: base64ToBytes(data.file.data) }
        : null,
    });
    await enqueueOp("updateVaultDocument", {
      documentId: id,
      name: data.name,
      expiry_date: data.expiry_date ?? null,
      note: data.note ?? null,
      folder: data.folder ?? null,
      file: data.file
        ? { file_name: data.file.file_name, mime_type: data.file.mime_type, data: data.file.data }
        : null,
    });
    return updated;
  }
}

async function updateVaultDocumentLocal(
  id: number,
  data: {
    name: string;
    expiry_date?: string | null;
    note?: string | null;
    folder?: string | null;
    file?: { file_name: string; mime_type: string; bytes: Uint8Array } | null;
  },
): Promise<VaultDocumentInterface> {
  const db = await getDb();

  if (data.file) {
    await db.runAsync(
      `UPDATE vault_documents
       SET name = ?, expiry_date = ?, note = ?, folder = ?, file_name = ?, mime_type = ?, size_bytes = ?, data = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      data.name,
      data.expiry_date ?? null,
      data.note ?? null,
      data.folder ?? null,
      data.file.file_name,
      data.file.mime_type,
      data.file.bytes.byteLength,
      data.file.bytes,
      id,
    );
  } else {
    await db.runAsync(
      `UPDATE vault_documents
       SET name = ?, expiry_date = ?, note = ?, folder = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      data.name,
      data.expiry_date ?? null,
      data.note ?? null,
      data.folder ?? null,
      id,
    );
  }

  const row = await db.getFirstAsync<VaultDocumentInterface>(
    `SELECT ${META_COLUMNS} FROM vault_documents WHERE id = ?`,
    id,
  );
  if (!row) throw new Error("failed to load updated document");
  return row;
}

export async function deleteVaultDocument(id: number): Promise<void> {
  try {
    return await remote.deleteVaultDocument(id);
  } catch (err) {
    if (!isOfflineError(err)) throw err;
    noteOfflineFallback();
    await deleteVaultDocumentLocal(id);
    await enqueueOp("deleteVaultDocument", { documentId: id });
  }
}

async function deleteVaultDocumentLocal(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM vault_documents WHERE id = ?", id);
}
