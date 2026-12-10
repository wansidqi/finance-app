import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // The schema-drift test loads the phone's db.ts, which imports expo-sqlite.
      "expo-sqlite": fileURLToPath(new URL("./test/shared/expo-sqlite-stub.ts", import.meta.url)),
    },
  },
});
