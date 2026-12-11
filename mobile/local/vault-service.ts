import { VaultDocumentInterface } from "@/interface/document-vault";
import { bytesToBase64 } from "@/services/base64";
import { getDb } from "./db";
import { isServerMode, shouldUseLocalReads, withLocalExecution } from "./data-source";
import * as remote from "./remote/vault";
import { isOfflineError, noteOfflineFallback } from "./remote/offline";
import { enqueueOp } from "./sync-outbox";

const META_COLUMNS =
  "id, name, file_name, mime_type, size_bytes, expiry_date, note, folder, created_at, updated_at";

export async function getAllDocuments(): Promise<VaultDocumentInterface[]> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getAllDocuments();
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const db = await getDb();
  return db.getAllAsync<VaultDocumentInterface>(
    `SELECT ${META_COLUMNS} FROM vault_documents ORDER BY created_at DESC, id DESC`,
  );
}

/** Loads a single document's bytes — kept separate from list/metadata reads so those never pull BLOB data. */
export async function getVaultDocumentData(
  id: number,
): Promise<{ mime_type: string; file_name: string; data: Uint8Array } | null> {
  if (!(await shouldUseLocalReads())) {
    try {
      return await remote.getVaultDocumentData(id);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
    }
  }
  const db = await getDb();
  const row = await db.getFirstAsync<{ mime_type: string; file_name: string; data: Uint8Array }>(
    "SELECT mime_type, file_name, data FROM vault_documents WHERE id = ?",
    id,
  );
  return row ?? null;
}

/**
 * Server mode: try the server first. Offline, store the document locally and
 * queue the upload — the bytes are read back from the local row into the
 * queued payload, so the flush sends exactly what is on this phone.
 */
export async function addVaultDocument(data: {
  name: string;
  file_name: string;
  mime_type: string;
  bytes: Uint8Array;
  expiry_date?: string | null;
  note?: string | null;
  folder?: string | null;
}): Promise<VaultDocumentInterface> {
  if (isServerMode()) {
    try {
      return await remote.addVaultDocument(data);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
      return withLocalExecution(async () => {
        const created = await addVaultDocumentLocal(data);
        const db = await getDb();
        const stored = await db.getFirstAsync<{ data: Uint8Array }>(
          "SELECT data FROM vault_documents WHERE id = ?",
          created.id,
        );
        await enqueueOp("createVaultDocument", {
          name: created.name,
          file_name: created.file_name,
          mime_type: created.mime_type,
          data: bytesToBase64(new Uint8Array(stored?.data ?? data.bytes)),
          expiry_date: created.expiry_date,
          note: created.note,
          folder: created.folder,
          localDocumentId: created.id,
        });
        return created;
      });
    }
  }
  return addVaultDocumentLocal(data);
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
    file?: { file_name: string; mime_type: string; bytes: Uint8Array } | null;
  },
): Promise<VaultDocumentInterface> {
  if (isServerMode()) {
    try {
      return await remote.updateVaultDocument(id, data);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
      return withLocalExecution(async () => {
        const updated = await updateVaultDocumentLocal(id, data);
        await enqueueOp("updateVaultDocument", {
          documentId: id,
          name: data.name,
          expiry_date: data.expiry_date ?? null,
          note: data.note ?? null,
          folder: data.folder ?? null,
          file: data.file
            ? { file_name: data.file.file_name, mime_type: data.file.mime_type, data: bytesToBase64(data.file.bytes) }
            : null,
        });
        return updated;
      });
    }
  }
  return updateVaultDocumentLocal(id, data);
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
  if (isServerMode()) {
    try {
      return await remote.deleteVaultDocument(id);
    } catch (err) {
      if (!isOfflineError(err)) throw err;
      noteOfflineFallback();
      return withLocalExecution(async () => {
        await deleteVaultDocumentLocal(id);
        await enqueueOp("deleteVaultDocument", { documentId: id });
      });
    }
  }
  return deleteVaultDocumentLocal(id);
}

async function deleteVaultDocumentLocal(id: number): Promise<void> {
  const db = await getDb();
  await db.runAsync("DELETE FROM vault_documents WHERE id = ?", id);
}
