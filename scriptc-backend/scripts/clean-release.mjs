import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

// Post-build tidy for releases/scriptc/windows/server.exe:
// - scriptc drops its LLVM IR (index.ll, ~30 MB) beside the `-o` output;
//   releases hold binaries only, so remove the intermediate.
// - write the standard "<sha256>  server.exe" sidecar next to the binary.
const exe = new URL("../../releases/scriptc/windows/server.exe", import.meta.url);
rmSync(new URL("../../releases/scriptc/windows/index.ll", import.meta.url), { force: true });
const hex = createHash("sha256").update(readFileSync(exe)).digest("hex");
writeFileSync(new URL("../../releases/scriptc/windows/server.exe.sha256", import.meta.url), hex + "  server.exe\n");
