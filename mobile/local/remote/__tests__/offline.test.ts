/**
 * The mirror stamp (server-mirror.json) records when the on-device mirror
 * was last pulled AND which account it was pulled for, so an account switch
 * can wipe the previous account's local data (services/server-export.ts).
 */
const mockFiles = new Map<string, string>();

jest.mock("expo-file-system", () => ({
  Paths: { document: "/documents" },
  Directory: class {
    exists = true;
    create(): void {}
    constructor(..._args: unknown[]) {}
  },
  File: class {
    name: string;
    constructor(_dir: unknown, name: string) {
      this.name = name;
    }
    get exists(): boolean {
      return mockFiles.has(this.name);
    }
    write(content: string): void {
      mockFiles.set(this.name, content);
    }
    async bytes(): Promise<Uint8Array> {
      return new TextEncoder().encode(mockFiles.get(this.name) ?? "");
    }
    delete(): void {
      mockFiles.delete(this.name);
    }
  },
}));

jest.mock("expo-secure-store", () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));

import { clearMirrorStamp, getLastMirrorAt, getMirrorUserId, writeMirrorStamp } from "../offline";
import { clearServerSession, setServerSession } from "../../server-session";

beforeEach(async () => {
  mockFiles.clear();
  await clearServerSession();
});

test("the stamp records the signed-in account, and no account when signed out", async () => {
  await writeMirrorStamp("2026-12-11T00:00:00.000Z");
  await expect(getLastMirrorAt()).resolves.toBe("2026-12-11T00:00:00.000Z");
  await expect(getMirrorUserId()).resolves.toBeNull();

  await setServerSession({ token: "t", userId: "u9", email: "u9@example.com" });
  await writeMirrorStamp("2026-12-11T01:00:00.000Z");
  await expect(getLastMirrorAt()).resolves.toBe("2026-12-11T01:00:00.000Z");
  await expect(getMirrorUserId()).resolves.toBe("u9");

  await clearServerSession();
  await writeMirrorStamp("2026-12-11T02:00:00.000Z");
  await expect(getLastMirrorAt()).resolves.toBe("2026-12-11T02:00:00.000Z");
  await expect(getMirrorUserId()).resolves.toBeNull();
});

test("clearMirrorStamp forgets both the time and the owner", async () => {
  await setServerSession({ token: "t", userId: "u9", email: "u9@example.com" });
  await writeMirrorStamp("2026-12-11T00:00:00.000Z");
  await expect(getMirrorUserId()).resolves.toBe("u9");
  await clearMirrorStamp();
  await expect(getLastMirrorAt()).resolves.toBeNull();
  await expect(getMirrorUserId()).resolves.toBeNull();
});
