// Smoke test for the .env wiring — no APK/Gradle build required.
//
//   bun scripts/test-env.mjs
//
// Verifies: gen-env release mode (DEV_RESET_SECRET empty, no SIGNING_*
// ever emitted), gen-env --dev mode (secret present iff .env has one),
// .env.example documents every key, and (when a local .env exists) its
// SIGNING_* keys are populated and GOOGLE_WEB_CLIENT_ID matches the
// committed native default_web_client_id. Values are never printed —
// only lengths and pass/fail. Restores release mode when done.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const genEnv = join(root, "scripts", "gen-env.mjs");
const generatedPath = join(root, "src", "local", "env.generated.ts");
const envPath = join(root, ".env");

let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) failures++;
};

const readEnv = (path) => {
  const values = {};
  if (!existsSync(path)) return values;
  for (const raw of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq > 0) values[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return values;
};

const generated = () => {
  const text = readFileSync(generatedPath, "utf8");
  const valueOf = (key) => {
    const m = text.match(new RegExp(`${key} = "([^"]*)"`));
    return m ? m[1] : null;
  };
  return { text, valueOf };
};

const runGen = (dev) =>
  execFileSync(process.execPath, [genEnv, ...(dev ? ["--dev"] : [])], { stdio: "pipe" });

try {
  const env = readEnv(envPath);
  const example = readEnv(join(root, ".env.example"));

  for (const key of ["GOOGLE_WEB_CLIENT_ID", "DATA_API_URL", "DEV_RESET_SECRET", "SIGNING_STORE_FILE", "SIGNING_STORE_PASSWORD", "SIGNING_KEY_ALIAS", "SIGNING_KEY_PASSWORD"]) {
    check(`.env.example documents ${key}`, key in example);
  }

  runGen(false);
  let g = generated();
  check("release: GOOGLE_WEB_CLIENT_ID exported", g.valueOf("GOOGLE_WEB_CLIENT_ID") !== null);
  check("release: DATA_API_URL exported", g.valueOf("DATA_API_URL") !== null);
  check("release: DEV_RESET_SECRET empty", g.valueOf("DEV_RESET_SECRET") === "");
  check("release: no SIGNING_* in generated module", !g.text.includes("SIGNING"));

  runGen(true);
  g = generated();
  const expectedSecret = env.DEV_RESET_SECRET ?? "";
  check(
    `dev: DEV_RESET_SECRET matches .env (len ${expectedSecret.length})`,
    g.valueOf("DEV_RESET_SECRET") === expectedSecret,
  );
  check("dev: no SIGNING_* in generated module", !g.text.includes("SIGNING"));

  if (existsSync(envPath)) {
    for (const key of ["GOOGLE_WEB_CLIENT_ID", "SIGNING_STORE_FILE", "SIGNING_STORE_PASSWORD", "SIGNING_KEY_ALIAS", "SIGNING_KEY_PASSWORD"]) {
      check(`.env ${key} populated (len ${(env[key] ?? "").length})`, (env[key] ?? "").length > 0);
    }
    const stringsXml = readFileSync(join(root, "android", "app", "src", "main", "res", "values", "strings.xml"), "utf8");
    const nativeId = stringsXml.match(/default_web_client_id">([^<]+)</)?.[1];
    check(
      ".env GOOGLE_WEB_CLIENT_ID matches native default_web_client_id",
      nativeId !== undefined && env.GOOGLE_WEB_CLIENT_ID === nativeId,
    );
  } else {
    console.log("SKIP  .env checks (no local .env — fresh clone is expected to have none)");
  }
} finally {
  runGen(false); // always leave the workspace in release mode
}

console.log(failures === 0 ? "\nAll env checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
