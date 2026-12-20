import {
  copyAsync,
  deleteAsync,
  downloadAsync,
  getInfoAsync,
  isFileSystemError,
  makeDirectoryAsync,
  readAsStringAsync,
  writeAsStringAsync,
  Paths,
} from "nitro-ui-file-system";
import type { DownloadResult } from "nitro-ui-file-system";

/**
 * expo-file-system (new File/Directory API) subset used by the app, over
 * nitro-ui-file-system's promise functions. Unlike Expo's synchronous
 * classes, every operation here is async (`await file.bytes()`,
 * `await dir.create()`); call sites in the ported services are adjusted to
 * await. Paths are `file://` URIs, matching nitro-ui-file-system.
 */

export { Paths, isFileSystemError };
export type { DownloadResult };

/** Native HTTP download straight to a file (no JS-side bytes): overwrites `fileUri` when asked. */
export function downloadFile(
  url: string,
  fileUri: string,
  options?: { headers?: Record<string, string>; overwrite?: boolean },
): Promise<DownloadResult> {
  return downloadAsync(url, fileUri, options);
}

function joinUri(base: string, ...parts: string[]): string {
  // Percent-encode each path segment. Document names are freeform ("Interview
  // Prep v2 — ….html"), and the native file system parses URIs with strict
  // java.net.URI/URL — raw spaces or non-ASCII characters made write/read
  // reject the path as "not a file:// URI".
  return parts.reduce((uri, part) => {
    if (part === "") return uri;
    const encoded = part
      .replace(/^\/+/, "")
      .split("/")
      .filter((segment) => segment !== "")
      .map(encodeURIComponent)
      .join("/");
    return encoded === "" ? uri : `${uri.replace(/\/+$/, "")}/${encoded}`;
  }, base);
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export class Directory {
  readonly uri: string;

  constructor(parent: string | Directory, ...parts: string[]) {
    const base = typeof parent === "string" ? parent : parent.uri;
    this.uri = joinUri(base, ...parts);
  }

  async exists(): Promise<boolean> {
    return (await getInfoAsync(this.uri)).exists;
  }

  async create(options?: { intermediates?: boolean }): Promise<void> {
    await makeDirectoryAsync(this.uri, { intermediates: options?.intermediates ?? false });
  }
}

export class File {
  readonly uri: string;

  constructor(parentOrUri: string | Directory | File, ...parts: string[]) {
    if (parts.length === 0) {
      this.uri =
        typeof parentOrUri === "string" ? parentOrUri : parentOrUri.uri;
      return;
    }
    const base =
      typeof parentOrUri === "string" ? parentOrUri : parentOrUri.uri;
    this.uri = joinUri(base, ...parts);
  }

  async exists(): Promise<boolean> {
    return (await getInfoAsync(this.uri)).exists;
  }

  async size(): Promise<number> {
    return (await getInfoAsync(this.uri)).size ?? 0;
  }

  async bytes(): Promise<Uint8Array> {
    const base64 = await readAsStringAsync(this.uri, { encoding: "base64" });
    return decodeBase64(base64);
  }

  /** Native base64 read — for uploads that already travel as base64 JSON, so JS never decodes+re-encodes. */
  async base64(): Promise<string> {
    return readAsStringAsync(this.uri, { encoding: "base64" });
  }

  async text(): Promise<string> {
    return readAsStringAsync(this.uri);
  }

  async write(contents: string | Uint8Array): Promise<void> {
    if (typeof contents === "string") {
      await writeAsStringAsync(this.uri, contents);
    } else {
      await writeAsStringAsync(this.uri, encodeBase64(contents), {
        encoding: "base64",
      });
    }
  }

  async copy(destination: File | Directory): Promise<void> {
    await copyAsync({ from: this.uri, to: destination.uri, overwrite: true });
  }

  async delete(): Promise<void> {
    await deleteAsync(this.uri, { idempotent: true }).catch(() => undefined);
  }
}
