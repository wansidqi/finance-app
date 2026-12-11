// Seeds demo data for one user through the HTTP API, so every figure goes through the real ledger,
// settlement and recurrence code (balances, history, haul, progress all agree).
//
//   node scripts/seed.mjs [--url http://127.0.0.1:3000] [--token <session key>] [--reset]
// Without --token a fresh account is registered on the server and seeded there.
//
// --reset first deletes that user's rows (needs the `finance-mariadb` docker container).
// Without --reset it refuses to run when the user already has accounts.
// Two things have no API and go in by SQL through the same container: asset_items (legacy) and the
// shared nisab_state_rates cache (filled from the static snapshot, since the Gemini refresh needs a key).
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const BASE = opt("--url", "http://127.0.0.1:3000").replace(/\/+$/, "");
let USER = opt("--user", "dev-user");
let TOKEN = opt("--token", process.env.SEED_TOKEN ?? "");
const RESET = args.includes("--reset");
const TZ = "480"; // Malaysia, for "today"-style endpoints

const TABLES = [
  "asset_items", "asset_value_history", "asset_allocations", "assets", "goal_sources", "goals",
  "liability_payments", "liabilities", "payment_reminders", "reminder_notification_settings",
  "recurring_transactions", "receipt_attachments", "transactions", "vault_documents",
  "tax_relief_caps", "lhdn_sync_state", "zakat_tracker", "pending_transactions", "capture_account_rules",
  "backup_metadata", "backup_settings", "ui_settings", "import_map",
];

function sql(statement) {
  return execFileSync("docker", ["exec", "-i", "finance-mariadb", "mariadb", "-uroot", "-p" + (process.env.DB_PASSWORD ?? "financepw"), "finance", "-e", statement], { encoding: "utf8" });
}

async function api(method, path, body, extraHeaders = {}) {
  const resp = await fetch(BASE + path, {
    method,
    headers: { "content-type": "application/json", ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}), "x-tz-offset": TZ, ...extraHeaders },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await resp.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  if (!resp.ok) throw new Error(`${method} ${path} -> ${resp.status} ${json?.error ?? text}`);
  return json;
}

const counts = {};
const note = (what, n = 1) => { counts[what] = (counts[what] ?? 0) + n; };

// ---- dates ----
const DAY = 86400000;
const now = Date.now();
const ago = (days, hour = 12) => {
  const d = new Date(now - days * DAY);
  d.setUTCHours(hour - 8, 0, 0, 0); // hour in Malaysia time
  return d.toISOString();
};
const ymd = (iso) => iso.slice(0, 10);
const inDays = (days) => new Date(now + days * DAY).toISOString();

async function ensureAuth() {
  if (TOKEN) return;
  const resp = await fetch(BASE + "/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: `seed-${Date.now()}@example.com`, password: "password123" }),
  });
  const text = await resp.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep text */ }
  if (!resp.ok) throw new Error(`register -> ${resp.status} ${json?.error ?? text} (or pass --token <session key>)`);
  TOKEN = json.token;
  USER = json.user.id;
  console.log(`Registered ${json.user.email} (${USER})`);
}

async function main() {
  await ensureAuth();
  await api("GET", "/health");

  if (RESET) {
    sql(TABLES.map((t) => `DELETE FROM ${t} WHERE user_id = '${USER.replace(/'/g, "")}'`).join("; "));
    console.log(`Reset: cleared ${USER}'s rows.`);
  } else if ((await api("GET", "/api/assets")).length > 0) {
    throw new Error(`${USER} already has accounts. Run with --reset to replace the data.`);
  }

  // ---- accounts and lines ----
  const acct = async (body) => {
    const a = await api("POST", "/api/assets", body);
    note("assets");
    return a;
  };
  const line = async (assetId, body) => {
    const l = await api("POST", "/api/assets/allocations", { asset_id: assetId, ...body });
    note("asset_allocations");
    return l.id;
  };
  const firstLine = async (assetId) => (await api("GET", `/api/assets/${assetId}/allocations`))[0].id;

  const maybank = await acct({ name: "Maybank Savings", platform: "Maybank", category: "CASH", label: "Main", amount: 24000 });
  const mainLine = await firstLine(maybank.id);
  const emergencyLine = await line(maybank.id, { label: "Emergency fund", category: "CASH", amount: 8000 });
  const holidayLine = await line(maybank.id, { label: "Holiday pot", category: "CASH", amount: 3000 });

  const tng = await acct({ name: "Touch 'n Go eWallet", platform: "TNG", category: "CASH", label: "Wallet", amount: 1500 });
  const tngLine = await firstLine(tng.id);

  const cimb = await acct({ name: "CIMB Current", platform: "CIMB", category: "CASH", label: "Current", amount: 9000 });
  const cimbLine = await firstLine(cimb.id);

  const gold = await acct({ name: "Public Gold", platform: "Public Gold", category: "GOLD", label: "Gold bars", amount: 14200, quantity: 40, unit: "g", cost_basis: 12000 });
  const goldLine = await firstLine(gold.id);

  const asnb = await acct({ name: "ASNB", platform: "ASNB", category: "STOCK", label: "ASB", amount: 15000, cost_basis: 14000 });
  const asnbLine = await firstLine(asnb.id);
  await line(asnb.id, { label: "Amanah Saham Bumiputera 2", category: "STOCK", amount: 5200, cost_basis: 5000, is_zakatable: false });

  const luno = await acct({ name: "Luno", platform: "Luno", category: "CRYPTO", label: "BTC", amount: 2300, quantity: 0.01, unit: "BTC", cost_basis: 1800 });
  const lunoLine = await firstLine(luno.id);

  const cash = await acct({ name: "Cash at home", category: "CASH", label: "Cash", amount: 350 });
  const cashLine = await firstLine(cash.id);

  const lent = await acct({ name: "Lent to a friend", category: "CASH", label: "Owed to me", amount: 1000, is_mine: false });
  note("(not-mine line)", 0);

  await api("PUT", "/api/assets/order", { ids: [maybank.id, tng.id, cimb.id, gold.id, asnb.id, luno.id, cash.id, lent.id] }).catch(() => {});
  await api("POST", `/api/assets/${tng.id}/total`, { total: 2000 }).catch(() => {}); // adds a value-history snapshot

  // asset_items (legacy table, no API)
  sql(`INSERT INTO asset_items (user_id, asset_id, name, quantity, unit, value, cost_basis, use_live_gold_price, note) VALUES
    ('${USER}', ${gold.id}, '1 oz gold bar', 31.1, 'g', 9300, 7900, 0, 'Bought 2025'),
    ('${USER}', ${gold.id}, '10 g gold bar', 10, 'g', 3100, 2600, 0, NULL),
    ('${USER}', ${luno.id}, 'Bitcoin', 0.01, 'BTC', 2300, 1800, 0, 'Cold storage'),
    ('${USER}', ${cash.id}, 'Red packet money', NULL, NULL, 350, NULL, 0, 'Raya')`);
  note("asset_items", 4);

  // ---- transactions: three months of life ----
  const tx = async (body) => {
    const t = await api("POST", "/api/transactions", body);
    note("transactions");
    return t;
  };
  const spend = (days, amount, category, description, allocation_id, extra = {}) =>
    tx({ type: "expense", amount, category, description, allocation_id, occurred_at: ago(days), ...extra });

  for (const m of [0, 1, 2]) {
    const base = m * 30;
    await tx({ type: "income", amount: 6800, category: "salary", description: "Salary", allocation_id: mainLine, occurred_at: ago(base + 8, 9) });
    await spend(base + 7, 1200, "bills", "Rent", mainLine);
    await spend(base + 6, 189.9, "bills", "TNB electricity", mainLine);
    await spend(base + 6, 129, "bills", "Unifi", mainLine);
    await spend(base + 5, 85.4, "groceries", "Jaya Grocer", tngLine);
    await spend(base + 4, 32, "transport", "Grab", tngLine);
    await spend(base + 3, 18.5, "food", "Nasi lemak", cashLine);
    await spend(base + 3, 56, "food", "Dinner with family", cimbLine);
    await spend(base + 2, 220, "shopping", "Shoes", cimbLine);
    await spend(base + 1, 64.9, "entertainment", "Cinema", tngLine);
    await tx({ type: "transfer", amount: 500, allocation_id: mainLine, to_allocation_id: emergencyLine, description: "Top up emergency fund", occurred_at: ago(base + 9) });
  }
  await tx({ type: "income", amount: 450, category: "dividend", description: "ASB dividend", allocation_id: asnbLine, occurred_at: ago(40) });
  await tx({ type: "income", amount: 120, category: "interest", description: "Savings interest", allocation_id: mainLine, occurred_at: ago(35) });
  await tx({ type: "expense", amount: 1500, category: "investment", description: "Bought gold", allocation_id: mainLine, occurred_at: ago(20) });
  await tx({ type: "expense", amount: 300, category: "investment", description: "Bought BTC", allocation_id: cimbLine, occurred_at: ago(18) });
  await tx({ type: "income", amount: 200, category: "investment", description: "Sold some BTC", allocation_id: lunoLine, occurred_at: ago(12) });
  await spend(15, 150, "giving", "Sedekah masjid", mainLine);
  await spend(14, 95, "health", "Clinic", cimbLine);
  await spend(13, 40, null, "Mystery charge (uncategorised)", tngLine);
  await spend(11, 240, "education", "Online course", cimbLine, { tax_relief_category: "lifestyle", assessment_year: 2026 });
  await spend(10, 1800, "shopping", "Laptop", cimbLine, { tax_relief_category: "lifestyle", assessment_year: 2026 });
  await spend(9, 650, "health", "Dental", cimbLine, { tax_relief_category: "medical", assessment_year: 2026 }).catch((e) => console.log("  (skipped medical tag:", e.message + ")"));
  await tx({ type: "expense", amount: 2500, category: "zakat", description: "Zakat fitrah and harta", allocation_id: mainLine, occurred_at: ago(60) });

  // ---- receipts (tiny PNG) and vault ----
  const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const laptop = (await api("GET", "/api/transactions")).find((t) => t.description === "Laptop");
  await api("POST", "/api/receipts", { transaction_id: laptop.id, file_name: "laptop-receipt.png", mime_type: "image/png", data: PNG });
  await api("POST", "/api/receipts", { transaction_id: laptop.id, file_name: "warranty.png", mime_type: "image/png", data: PNG });
  note("receipt_attachments", 2);
  const doc = (name, extra) => api("POST", "/api/vault", { name, file_name: name.toLowerCase().replace(/\W+/g, "-") + ".png", mime_type: "image/png", data: PNG, ...extra }).then(() => note("vault_documents"));
  await doc("Passport", { expiry_date: ymd(inDays(400)), folder: "ID", note: "Renew a year ahead" });
  await doc("Car insurance", { expiry_date: ymd(inDays(25)), folder: "Insurance" });
  await doc("Driving licence", { expiry_date: ymd(inDays(900)), folder: "ID" });
  await doc("Tenancy agreement", {});

  // ---- reminders, commitments, debts, Pay now ----
  const rem = (body) => api("POST", "/api/reminders", body).then((r) => { note("payment_reminders"); return r; });
  await rem({ name: "Renew road tax", recurrence: "yearly", next_due_date: inDays(60) });
  await rem({ name: "Pay quit rent", recurrence: "one_time", next_due_date: inDays(9) });
  await rem({ name: "Overdue: insurance premium", recurrence: "monthly", next_due_date: ago(5) });
  await api("PUT", "/api/reminders/notification-settings", { mode: "custom", offsets_days: [7, 1, 0], hour: 9, minute: 0 });
  note("reminder_notification_settings");

  const liab = (body) => api("POST", "/api/liabilities", body).then((l) => { note("liabilities"); return l; });
  const car = await liab({ category: "loan", name: "Car loan", total_balance: 42000, monthly_payment: 980, reminder_due_date: inDays(12) });
  const card = await liab({ category: "credit_card", name: "Credit card", total_balance: 3200, monthly_payment: 400, reminder_due_date: inDays(4) });
  const rentC = await liab({ category: "Commitment", name: "Rent", monthly_payment: 1200, reminder_due_date: inDays(18) });
  await liab({ category: "Commitment", name: "Unifi", monthly_payment: 129, reminder_due_date: inDays(20) });
  await api("POST", `/api/liabilities/${car.id}/pay`, { amount: 980, asset_id: maybank.id, paid_at: ago(18) });
  await api("POST", `/api/liabilities/${card.id}/pay`, { amount: 400, asset_id: cimb.id, paid_at: ago(6) });
  await api("POST", `/api/liabilities/${rentC.id}/pay`, { amount: 1200, asset_id: maybank.id, paid_at: ago(3) });
  note("liability_payments", 3);

  // ---- recurring ----
  const netflix = await tx({ type: "expense", amount: 54.9, category: "entertainment", description: "Netflix", allocation_id: cimbLine, occurred_at: ago(34) });
  const gym = await tx({ type: "expense", amount: 120, category: "health", description: "Gym", allocation_id: cimbLine, occurred_at: ago(3) });
  const coffee = await tx({ type: "expense", amount: 8, category: "food", description: "Morning coffee", allocation_id: cashLine, occurred_at: ago(2) });
  for (const [t, f] of [[netflix, "MONTHLY"], [gym, "MONTHLY"], [coffee, "DAILY"]]) {
    await api("POST", "/api/recurring", { transaction_id: t.id, frequency: f });
    note("recurring_transactions");
  }
  const due = await api("GET", "/api/recurring/due", undefined, { "x-today": ymd(new Date().toISOString()) });
  if (due.length > 0) await api("POST", `/api/recurring/${due[0].id}/record`).then(() => note("(recurring recorded)", 0));

  // ---- goals ----
  const goal = (body) => api("POST", "/api/goals", body).then((g) => { note("goals"); return g; });
  const holiday = await goal({ name: "Japan holiday", target_amount: 9000, target_date: ymd(inDays(240)), sources: [{ allocation_id: holidayLine, earmark_amount: 3000 }, { allocation_id: mainLine, earmark_amount: 2000 }] });
  await goal({ name: "Emergency fund (6 months)", target_amount: 30000, sources: [{ allocation_id: emergencyLine }] });
  await goal({ name: "New phone", target_amount: 4000, sources: [{ allocation_id: cashLine }] });
  const done = await goal({ name: "Buy a laptop", target_amount: 1800, sources: [{ allocation_id: cimbLine, earmark_amount: 1800 }] });
  await api("POST", `/api/goals/${done.id}/complete`);
  note("goal_sources", 5);
  void holiday;

  // ---- zakat (needs nisab: seed the shared cache from the static snapshot first) ----
  sql(`INSERT INTO nisab_state_rates (state, zakat_agency, nisab_rm, gold_uruf_worn_grams, source_url, as_of) VALUES
    ('wp_kl_putrajaya_labuan', 'Pusat Pungutan Zakat (PPZ-MAIWP)', 33996.00, NULL, 'https://zakat2u.com.my/', '2026-08'),
    ('selangor', 'Lembaga Zakat Selangor (LZS)', 38748.00, NULL, 'https://www.zakatselangor.com.my/', '2026-08'),
    ('johor', 'Majlis Agama Islam Johor (MAIJ)', 45825.48, NULL, 'https://www.maij.gov.my/', '2026-08'),
    ('perak', 'MAIPk / ZAPAR', 46954.31, NULL, 'https://zapar.com.my/index.php/nisab', '2026-08')
    ON DUPLICATE KEY UPDATE nisab_rm = VALUES(nisab_rm)`);
  const zk = await api("GET", "/api/zakat", undefined, { "x-state": "selangor" }); // first read anchors each haul
  note("zakat_tracker", zk.length);
  await api("PUT", "/api/zakat/tracker", { category: "CASH", last_paid_date: ymd(ago(60)) }, { "x-state": "selangor" });

  // ---- tax relief ----
  await api("GET", "/api/tax-relief/years/2026/caps");
  await api("PUT", "/api/tax-relief/years/2026/caps/lifestyle", { cap_amount: 2500 });
  await api("GET", "/api/tax-relief/years/2025/caps");
  note("tax_relief_caps", 24);
  await api("POST", "/api/tax-relief/years/2026/sync/check", {}).then(() => note("lhdn_sync_state")).catch((e) => console.log("  (LHDN check:", e.message + ")"));

  // ---- capture: rules, alerts ----
  await api("POST", "/api/capture/rules/learn", { source_app: "com.cimb.octo", allocation_id: cimbLine });
  note("capture_account_rules");
  const alert = (app, label, text, daysAgo) => ({ source: "android_notification", app, appLabel: label, title: label, text, postedAt: Date.parse(ago(daysAgo, 14)) });
  const alerts = [
    alert("com.maybank2u.life", "MAE", "You have spent RM45.90 at TESCO SETIA ALAM with card ending 1234.", 2),
    alert("com.maybank2u.life", "MAE", "You paid RM12.00 to GRAB.", 1),
    alert("my.com.tngdigital.ewallet", "TNG eWallet", "You paid RM8.50 to KOPI KENANGAN.", 1),
    alert("com.cimb.octo", "CIMB OCTO", "You have spent RM77.00 at WATSONS PAVILION.", 0),
    alert("com.maybank2u.life", "MAE", "Your TAC for transfer of RM250.00 is 123456.", 1),
  ];
  for (const a of alerts) {
    const r = await api("POST", "/api/capture/events", a);
    note(`capture:${r.status}`);
  }
  await api("POST", "/api/capture/events", { source: "ios_shortcut", app: "apple_pay", appLabel: "Visa 1155", amount: "RM8.00", merchant: "Kopi Kenangan", postedAt: Date.parse(ago(0, 10)) });

  // ---- backup + UI settings ----
  await api("PUT", "/api/backup/settings", { auto_backup_enabled: true, google_account_email: "demo@example.com" });
  note("backup_settings");
  await api("POST", "/api/backup", { drive_file_id: "demo-file-1", filename: "backup_2026-12-01.enc", size_bytes: 482113, schema_version: 12, app_version: "1.0.0", encrypted: true, status: "SUCCESS" }).then(() => note("backup_metadata")).catch((e) => console.log("  (backup record:", e.message + ")"));
  await api("POST", "/api/backup", { drive_file_id: "demo-file-2", filename: "backup_2026-12-08.enc", size_bytes: 497802, schema_version: 12, app_version: "1.0.0", encrypted: true, status: "SUCCESS" }).then(() => note("backup_metadata")).catch(() => {});
  const ui = await api("GET", "/api/ui-settings");
  await api("PUT", "/api/ui-settings", { ...ui, id: undefined, user_id: undefined }).then(() => note("ui_settings"));

  // nisab_meta: mark this month refreshed so the scheduler does not try Gemini
  sql(`INSERT INTO nisab_meta (meta_key, meta_value) VALUES ('lastRefreshedMonth', '${new Date().toISOString().slice(0, 7)}') ON DUPLICATE KEY UPDATE meta_value = VALUES(meta_value)`);

  console.log("\nSeeded for", USER);
  console.log(counts);
  const rows = sql(TABLES.concat(["nisab_state_rates", "nisab_meta"]).map((t) => `SELECT '${t}' AS t, COUNT(*) AS n FROM ${t}${t.startsWith("nisab") ? "" : ` WHERE user_id = '${USER}'`}`).join(" UNION ALL "));
  console.log(rows);
}

main().catch((e) => {
  console.error("\nSeed failed:", e.message);
  process.exit(1);
});
