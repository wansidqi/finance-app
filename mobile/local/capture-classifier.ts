import type { IncomeCategory, SpendingCategory, TransactionCategory } from "@/interface/transaction";

// Money out that isn't plain spending.
const ZAKAT = /\bzakat\b/i;
const LOAN = /\b(loan|pinjaman|ptptn|financing|pembiayaan|hire purchase|instal(?:l)?ment|ansuran)\b/i;
// Money in, by where it came from. Checked in this order.
const INCOME_WORDS: [IncomeCategory, RegExp][] = [
  ["dividend", /\b(dividends?|dividen|distribution|agihan)\b/i],
  ["interest", /\b(interest|faedah|hibah|profit paid)\b/i],
  ["refund", /\b(refund|bayaran balik|pemulangan|reversal|cashback)\b/i],
  ["salary", /\b(salary|gaji|payroll|elaun|allowance)\b/i],
];

/**
 * A category the alert's own words make certain, whatever the merchant: loan
 * and zakat payments, dividends, interest/hibah, refunds, salary. Null when
 * the words don't say (an expense then falls back to its merchant).
 */
export function classifyCategory(direction: "income" | "expense", text: string): TransactionCategory | null {
  if (direction === "expense") {
    if (ZAKAT.test(text)) return "zakat";
    if (LOAN.test(text)) return "debt";
    return null;
  }
  return INCOME_WORDS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

/**
 * Common Malaysian merchants and words → spending category. Checked in
 * order; the first match wins, so more specific entries come first (a
 * Grab*Food receipt is food, plain Grab is transport).
 */
const CATEGORY_KEYWORDS: [SpendingCategory, RegExp][] = [
  ["food", /\b(grab ?food|food ?panda|shopee ?food|kopi|coffee|cafe|caf[eé]|starbucks|zus|tealive|chagee|mcd|mcdonald|kfc|pizza|domino|subway|texas chicken|marrybrown|secret recipe|old town|oldtown|nasi|mamak|restoran|restaurant|bakery|burger|sushi|mixue|bubble tea|boost juice)\b/i],
  ["groceries", /\b(tesco|lotus'?s|aeon|mydin|giant|jaya grocer|village grocer|99 ?speed ?mart|econsave|nsk|hero market|mercato|cold storage|family ?mart|7-?eleven|kk ?mart|speedmart|pasar|grocer)/i],
  ["transport", /\b(grab|petronas|shell|petron|caltex|bhpetrol|buraq|touch ?'?n ?go|tng|plus highway|toll|tol|parking|letak kereta|lrt|mrt|rapid ?kl|ktm|ets|airasia ride|maxim|indrive|myvi service|setel)\b/i],
  ["bills", /\b(tnb|tenaga|unifi|tm net|maxis|celcom|digi|umobile|u mobile|yes 4g|astro|air selangor|syabas|indah water|iwk|cukai|assessment|quit rent|cukai pintu|takaful|insurans|insurance|etiqa|prudential|great eastern|allianz|aia)\b/i],
  ["health", /\b(guardian|watsons|caring|big pharmacy|alpro|pharmacy|farmasi|klinik|clinic|hospital|dental|pergigian|optical)\b/i],
  ["shopping", /\b(shopee|lazada|tiktok shop|zalora|uniqlo|h&m|ikea|mr ?diy|daiso|eco shop|kaison|decathlon|sephora|parkson|padini|apple store|courts|senheng|harvey norman)\b/i],
  ["entertainment", /\b(netflix|spotify|disney|youtube|gsc|tgv|mbo|cinema|wayang|steam|playstation|xbox|bowling|karaoke)\b/i],
  ["travel", /\b(airasia|malaysia airlines|batik air|firefly|agoda|booking\.com|airbnb|hotel|traveloka|klook|trip\.com)\b/i],
  ["education", /\b(school|sekolah|tuition|tuisyen|university|universiti|college|kolej|udemy|coursera|bookstore|popular|mph|kinokuniya)\b/i],
  ["giving", /\b(masjid|mosque|surau|sedekah|derma|infaq|wakaf|waqf|yayasan|charity|donation)\b/i],
];

/**
 * Best-guess spending category for an expense; null when nothing is
 * recognised. Only the merchant is checked when there is one: the rest of an
 * alert names the bank or wallet itself ("Touch 'n Go"), not what was bought.
 */
export function guessCategory(merchant: string | null, text: string): SpendingCategory | null {
  const haystack = merchant?.trim() ? merchant : text;
  for (const [category, pattern] of CATEGORY_KEYWORDS) {
    if (pattern.test(haystack)) return category;
  }
  return null;
}
