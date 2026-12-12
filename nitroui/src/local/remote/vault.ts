import { VaultDocumentInterface } from "@/interface/document-vault";
import { base64ToBytes, bytesToBase64 } from "@/services/base64";
import { ServerApiError, serverDelete, serverGet, serverPost, serverPut } from "../server-api";

function toDoc(r: any): VaultDocumentInterface {
  return {
    id: Number(r.id),
    name: r.name,
    file_name: r.file_name,
    mime_type: r.mime_type,
    size_bytes: Number(r.size_bytes),
    expiry_date: r.expiry_date ?? null,
    note: r.note ?? null,
    folder: r.folder ?? null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

export async function getAllDocuments(): Promise<VaultDocumentInterface[]> {
  const rows = await serverGet<any[]>("/api/vault");
  return rows.map(toDoc);
}

export async function getVaultDocumentData(id: number): Promise<{ mime_type: string; file_name: string; data: Uint8Array } | null> {
  try {
    const r = await serverGet<any>(`/api/vault/${id}`);
    return { mime_type: r.mime_type, file_name: r.file_name, data: base64ToBytes(r.data) };
  } catch (err) {
    if (err instanceof ServerApiError && err.status === 404) return null;
    throw err;
  }
}

export async function addVaultDocument(data: {
  name: string;
  file_name: string;
  mime_type: string;
  bytes: Uint8Array;
  expiry_date?: string | null;
  note?: string | null;
  folder?: string | null;
  /** Offline outbox id set by the flush path; the server dedups retries on it. */
  client_uuid?: string;
}): Promise<VaultDocumentInterface> {
  const row = await serverPost<any>("/api/vault", {
    name: data.name,
    file_name: data.file_name,
    mime_type: data.mime_type,
    data: bytesToBase64(data.bytes),
    expiry_date: data.expiry_date ?? null,
    note: data.note ?? null,
    folder: data.folder ?? null,
    ...(data.client_uuid ? { client_uuid: data.client_uuid } : {}),
  });
  return toDoc(row);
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
  const body: Record<string, unknown> = {
    name: data.name,
    expiry_date: data.expiry_date ?? null,
    note: data.note ?? null,
    folder: data.folder ?? null,
  };
  if (data.file) {
    body.file = {
      file_name: data.file.file_name,
      mime_type: data.file.mime_type,
      data: bytesToBase64(data.file.bytes),
    };
  }
  return toDoc(await serverPut<any>(`/api/vault/${id}`, body));
}

export async function deleteVaultDocument(id: number): Promise<void> {
  await serverDelete(`/api/vault/${id}`);
}
