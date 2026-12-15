import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      // The schema-drift test loads the phone's db.ts (now nitroui's), whose
      // sqlite-adapter imports nitro-sqlite.
      "nitro-sqlite": fileURLToPath(new URL("./test/shared/nitro-sqlite-stub.ts", import.meta.url)),
    },
  },
});
