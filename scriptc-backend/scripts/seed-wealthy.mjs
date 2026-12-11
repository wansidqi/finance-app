// Seeds a wealthy demo profile (roughly RM 3.5M net worth) through the HTTP API, so every figure goes through the
// real ledger, settlement and recurrence code. Meant for comparing what the app shows on the phone with what the server holds.
//
//   node scripts/seed-wealthy.mjs [--url http://127.0.0.1:3000] [--token <session key>]
// Without --token a fresh account is registered on the server and seeded there.
//
// API only (no SQL, no docker). Refuses to run when the user already has accounts.
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const BASE = opt("--url", "http://127.0.0.1:3000").replace(/\/+$/, "");
let USER = opt("--user", "dev-user");
let TOKEN = opt("--token", process.env.SEED_TOKEN ?? "");
const TZ = "480";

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
  if ((await api("GET", "/api/assets")).length > 0) throw new Error(`${USER} already has accounts on this server.`);

  const acct = async (body) => { const a = await api("POST", "/api/assets", body); note("assets"); return a; };
  const line = async (assetId, body) => { const l = await api("POST", "/api/assets/allocations", { asset_id: assetId, ...body }); note("asset_allocations"); return l.id; };
  const firstLine = async (assetId) => (await api("GET", `/api/assets/${assetId}/allocations`))[0].id;

  // ---- accounts and lines ----
  const maybank = await acct({ name: "Maybank Premier Wealth", platform: "Maybank", category: "CASH", label: "Main current", amount: 185000 });
  const mainLine = await firstLine(maybank.id);
  const emergencyLine = await line(maybank.id, { label: "Emergency fund (12 months)", category: "CASH", amount: 150000 });
  const holidayLine = await line(maybank.id, { label: "Holiday pot", category: "CASH", amount: 40000 });

  const cimb = await acct({ name: "CIMB Preferred", platform: "CIMB", category: "CASH", label: "Current", amount: 92000 });
  const cimbLine = await firstLine(cimb.id);

  const hlb = await acct({ name: "Hong Leong Fixed Deposit", platform: "Hong Leong Bank", category: "CASH", label: "12-month FD", amount: 500000 });
  await firstLine(hlb.id);

  const th = await acct({ name: "Tabung Haji", platform: "Tabung Haji", category: "CASH", label: "Savings", amount: 120000 });
  await firstLine(th.id);

  const gold = await acct({ name: "Public Gold", platform: "Public Gold", category: "GOLD", label: "Gold bars", amount: 284000, quantity: 800, unit: "g", cost_basis: 236000 });
  await firstLine(gold.id);

  const bursa = await acct({ name: "Bursa Malaysia portfolio", platform: "Rakuten Trade", category: "STOCK", label: "Blue chips", amount: 640000, cost_basis: 470000 });
  await firstLine(bursa.id);
  await line(bursa.id, { label: "Unit trusts (Public Mutual)", category: "STOCK", amount: 310000, cost_basis: 260000 });

  const us = await acct({ name: "US stocks", platform: "Moomoo", category: "STOCK", label: "US equities", amount: 420000, cost_basis: 310000 });
  await firstLine(us.id);

  const asnb = await acct({ name: "ASNB", platform: "ASNB", category: "STOCK", label: "ASB", amount: 300000, cost_basis: 285000 });
  await firstLine(asnb.id);

  const luno = await acct({ name: "Luno", platform: "Luno", category: "CRYPTO", label: "BTC", amount: 285000, quantity: 0.8, unit: "BTC", cost_basis: 150000 });
  await firstLine(luno.id);

  const property = await acct({ name: "Properties (market value)", category: "CASH", label: "Bangsar condo", amount: 1650000, is_zakatable: false });
  await firstLine(property.id);
  await line(property.id, { label: "Rental terrace, Subang", category: "CASH", amount: 980000, is_zakatable: false });

  const cash = await acct({ name: "Cash at home", category: "CASH", label: "Cash", amount: 15000 });
  const cashLine = await firstLine(cash.id);

  await api("POST", `/api/assets/${cimb.id}/total`, { total: 98000 }).catch(() => {}); // adds a value-history snapshot

  // ---- transactions: three months ----
  const tx = async (body) => { const t = await api("POST", "/api/transactions", body); note("transactions"); return t; };
  const spend = (days, amount, category, description, allocation_id, extra = {}) =>
    tx({ type: "expense", amount, category, description, allocation_id, occurred_at: ago(days), ...extra });

  for (const m of [0, 1, 2]) {
    const b = m * 30;
    await tx({ type: "income", amount: 48000, category: "salary", description: "Director salary", allocation_id: mainLine, occurred_at: ago(b + 8, 9) });
    await tx({ type: "income", amount: 9500, category: "other", description: "Rental income (Subang)", allocation_id: mainLine, occurred_at: ago(b + 6, 10) });
    await spend(b + 7, 7800, "bills", "Home loan instalment", mainLine);
    await spend(b + 7, 4200, "bills", "Car loan instalment", mainLine);
    await spend(b + 6, 4500, "education", "Children's school fees", cimbLine);
    await spend(b + 6, 850, "bills", "Condo maintenance", mainLine);
    await spend(b + 6, 620, "bills", "TNB electricity", mainLine);
    await spend(b + 5, 1850, "bills", "Insurance premium", cimbLine);
    await spend(b + 5, 1240, "groceries", "Village Grocer", cimbLine);
    await spend(b + 4, 780, "food", "Dinner at Nobu", cimbLine);
    await spend(b + 4, 320, "transport", "Petrol and Grab", cimbLine);
    await spend(b + 3, 2400, "shopping", "Clothes and accessories", cimbLine);
    await spend(b + 2, 1500, "entertainment", "Golf club and family outing", cimbLine);
    await spend(b + 1, 180, "food", "Weekend brunch", cashLine);
    await tx({ type: "transfer", amount: 10000, allocation_id: mainLine, to_allocation_id: emergencyLine, description: "Top up emergency fund", occurred_at: ago(b + 9) });
  }
  await tx({ type: "income", amount: 6200, category: "dividend", description: "Dividends (Bursa)", allocation_id: mainLine, occurred_at: ago(40) });
  await tx({ type: "income", amount: 7500, category: "dividend", description: "ASB dividend", allocation_id: mainLine, occurred_at: ago(38) });
  await tx({ type: "income", amount: 3100, category: "interest", description: "Fixed deposit profit", allocation_id: mainLine, occurred_at: ago(30) });
  await tx({ type: "expense", amount: 40000, category: "investment", description: "Bought gold", allocation_id: mainLine, occurred_at: ago(22) });
  await tx({ type: "expense", amount: 25000, category: "investment", description: "Bought BTC", allocation_id: cimbLine, occurred_at: ago(18) });
  await spend(16, 18000, "giving", "Sedekah and waqf", mainLine);
  await spend(14, 9800, "health", "Family health screening", cimbLine, { tax_relief_category: "medical", assessment_year: 2026 });
  await spend(13, 4200, null, "Unclassified card charge", cimbLine);
  await spend(11, 3500, "education", "Executive course", cimbLine, { tax_relief_category: "lifestyle", assessment_year: 2026 });
  await spend(9, 6800, "shopping", "Laptop and phone", cimbLine, { tax_relief_category: "lifestyle", assessment_year: 2026 });
  await spend(45, 24000, "zakat", "Zakat harta", mainLine);
  await spend(55, 32000, "travel", "Family trip to Japan", mainLine);

  // ---- reminders, commitments, debts, Pay now ----
  const rem = (body) => api("POST", "/api/reminders", body).then((r) => { note("payment_reminders"); return r; });
  await rem({ name: "Renew road tax (Porsche)", recurrence: "yearly", next_due_date: inDays(70) });
  await rem({ name: "Quit rent (Bangsar condo)", recurrence: "yearly", next_due_date: inDays(9) });
  await rem({ name: "Overdue: club membership", recurrence: "monthly", next_due_date: ago(4) });

  const liab = (body) => api("POST", "/api/liabilities", body).then((l) => { note("liabilities"); return l; });
  const home = await liab({ category: "loan", name: "Home loan (Bangsar condo)", total_balance: 1150000, monthly_payment: 7800, reminder_due_date: inDays(12) });
  const rentalLoan = await liab({ category: "loan", name: "Rental property loan (Subang)", total_balance: 640000, monthly_payment: 3900, reminder_due_date: inDays(14) });
  const car = await liab({ category: "loan", name: "Car loan (Porsche)", total_balance: 290000, monthly_payment: 4200, reminder_due_date: inDays(10) });
  const card = await liab({ category: "credit_card", name: "Amex Platinum", total_balance: 21500, monthly_payment: 5000, reminder_due_date: inDays(4) });
  const school = await liab({ category: "Commitment", name: "School fees", monthly_payment: 4500, reminder_due_date: inDays(18) });
  await liab({ category: "Commitment", name: "Insurance premium", monthly_payment: 1850, reminder_due_date: inDays(20) });
  await api("POST", `/api/liabilities/${home.id}/pay`, { amount: 7800, asset_id: maybank.id, paid_at: ago(20) });
  await api("POST", `/api/liabilities/${rentalLoan.id}/pay`, { amount: 3900, asset_id: maybank.id, paid_at: ago(19) });
  await api("POST", `/api/liabilities/${car.id}/pay`, { amount: 4200, asset_id: maybank.id, paid_at: ago(18) });
  await api("POST", `/api/liabilities/${card.id}/pay`, { amount: 5000, asset_id: cimb.id, paid_at: ago(6) });
  await api("POST", `/api/liabilities/${school.id}/pay`, { amount: 4500, asset_id: cimb.id, paid_at: ago(3) });
  note("liability_payments", 5);

  // ---- recurring ----
  const sub = (days, amount, category, description, allocation_id) =>
    tx({ type: "expense", amount, category, description, allocation_id, occurred_at: ago(days) });
  const golf = await sub(34, 1200, "entertainment", "Golf club membership", cimbLine);
  const gym = await sub(3, 650, "health", "Private gym", cimbLine);
  const streaming = await sub(10, 120, "entertainment", "Streaming bundle", cimbLine);
  for (const [t, f] of [[golf, "MONTHLY"], [gym, "MONTHLY"], [streaming, "MONTHLY"]]) {
    await api("POST", "/api/recurring", { transaction_id: t.id, frequency: f });
    note("recurring_transactions");
  }

  // ---- goals ----
  const goal = (body) => api("POST", "/api/goals", body).then((g) => { note("goals"); return g; });
  await goal({ name: "Children's education fund", target_amount: 500000, target_date: ymd(inDays(1800)), sources: [{ allocation_id: emergencyLine, earmark_amount: 50000 }, { allocation_id: mainLine, earmark_amount: 100000 }] });
  await goal({ name: "Europe holiday", target_amount: 80000, target_date: ymd(inDays(200)), sources: [{ allocation_id: holidayLine, earmark_amount: 40000 }] });
  await goal({ name: "Investment property deposit", target_amount: 400000, sources: [{ allocation_id: cimbLine, earmark_amount: 60000 }] });
  const done = await goal({ name: "Replace home office", target_amount: 15000, sources: [{ allocation_id: cashLine, earmark_amount: 15000 }] });
  await api("POST", `/api/goals/${done.id}/complete`);
  note("goal_sources", 4);

  // ---- zakat and tax relief ----
  const zk = await api("GET", "/api/zakat", undefined, { "x-state": "selangor" });
  note("zakat_tracker", zk.length);
  await api("PUT", "/api/zakat/tracker", { category: "CASH", last_paid_date: ymd(ago(45)) }, { "x-state": "selangor" });
  await api("GET", "/api/tax-relief/years/2026/caps");
  note("tax_relief_caps", 12);

  console.log("\nSeeded", USER);
  console.log(counts);
  const assets = await api("GET", "/api/assets");
  console.log("accounts on the server:", assets.length);
}

main().catch((e) => {
  console.error("\nSeed failed:", e.message);
  process.exit(1);
});
