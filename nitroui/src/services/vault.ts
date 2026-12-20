import {
  addVaultDocument as localAddVaultDocument,
  deleteVaultDocument as localDeleteVaultDocument,
  getAllDocuments,
  prepareVaultDocumentFile,
  rememberVaultDocumentFile,
  updateVaultDocument as localUpdateVaultDocument,
} from "@/local/vault-service";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { File } from "@/platform/file-system";

const VAULT_KEY = ["vault-documents"];

export const useGetVaultDocuments = () => {
  return useQuery({
    queryKey: VAULT_KEY,
    queryFn: getAllDocuments,
  });
};

type AddVaultDocumentInput = {
  name: string;
  uri: string;
  file_name: string;
  mime_type: string;
  expiry_date?: string | null;
  note?: string | null;
  folder?: string | null;
};

export const useAddVaultDocument = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ uri, ...rest }: AddVaultDocumentInput) => {
      // Read base64 natively: the wire protocol is base64 JSON, so no JS bytes/encode loop.
      const data = await new File(uri).base64();
      const created = await localAddVaultDocument({ ...rest, data });
      await rememberVaultDocumentFile(created, uri);
      return created;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: VAULT_KEY });
    },
  });
};

type UpdateVaultDocumentInput = {
  id: number;
  name: string;
  expiry_date?: string | null;
  note?: string | null;
  folder?: string | null;
  file?: { uri: string; file_name: string; mime_type: string } | null;
};

export const useUpdateVaultDocument = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, file, ...rest }: UpdateVaultDocumentInput) => {
      const data = file ? await new File(file.uri).base64() : null;
      const updated = await localUpdateVaultDocument(id, {
        ...rest,
        file: file && data !== null ? { file_name: file.file_name, mime_type: file.mime_type, data } : null,
      });
      if (file && data !== null) await rememberVaultDocumentFile(updated, file.uri);
      return updated;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: VAULT_KEY });
    },
  });
};

export const useDeleteVaultDocument = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => localDeleteVaultDocument(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: VAULT_KEY });
    },
  });
};

export { prepareVaultDocumentFile };
