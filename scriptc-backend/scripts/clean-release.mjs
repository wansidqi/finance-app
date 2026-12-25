import { rmSync } from "node:fs";

// scriptc drops its LLVM IR (index.ll, ~30 MB) beside the `-o` output.
// releases/ holds release binaries only, so the build script runs this
// after a successful compile to remove the intermediate.
rmSync(new URL("../../releases/index.ll", import.meta.url), { force: true });
