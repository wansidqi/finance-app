import { ReceiptAttachmentInterface } from "@/interface/receipt";
import { base64ToBytes, bytesToBase64 } from "@/services/base64";
import { ServerApiError, serverDelete, serverGet, serverPost } from "../server-api";

function toMeta(r: any): ReceiptAttachmentInterface {
  return {
    id: Number(r.id),
    transaction_id: Number(r.transaction_id),
    file_name: r.file_name,
    mime_type: r.mime_type,
    size_bytes: Number(r.size_bytes),
    created_at: r.created_at,
  };
}

export async function getReceiptsByTransaction(transactionId: number): Promise<ReceiptAttachmentInterface[]> {
  const rows = await serverGet<any[]>(`/api/receipts/by-transaction/${transactionId}`);
  return rows.map(toMeta);
}

export async function getReceiptData(id: number): Promise<{ mime_type: string; file_name: string; data: Uint8Array } | null> {
  try {
    const r = await serverGet<any>(`/api/receipts/${id}`);
    return { mime_type: r.mime_type, file_name: r.file_name, data: base64ToBytes(r.data) };
  } catch (err) {
    if (err instanceof ServerApiError && err.status === 404) return null;
    throw err;
  }
}

export async function addReceipt(data: {
  transaction_id: number;
  file_name: string;
  mime_type: string;
  bytes: Uint8Array;
  /** Offline outbox id set by the flush path; the server dedups retries on it. */
  client_uuid?: string;
}): Promise<ReceiptAttachmentInterface> {
  const row = await serverPost<any>("/api/receipts", {
    transaction_id: data.transaction_id,
    file_name: data.file_name,
    mime_type: data.mime_type,
    data: bytesToBase64(data.bytes),
    ...(data.client_uuid ? { client_uuid: data.client_uuid } : {}),
  });
  return toMeta(row);
}

export async function deleteReceipt(id: number): Promise<void> {
  await serverDelete(`/api/receipts/${id}`);
}

/** One request: DELETE /api/receipts/by-transaction/:id. */
export async function deleteReceiptsByTransaction(transactionId: number): Promise<void> {
  await serverDelete(`/api/receipts/by-transaction/${transactionId}`);
}
