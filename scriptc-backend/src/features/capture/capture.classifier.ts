// Ported from mobile/local/capture-classifier.ts. Pure: words in, a category (or null) out.

// Money out that isn't plain spending.
const ZAKAT = /\bzakat\b/i;
const LOAN = /\b(loan|pinjaman|ptptn|financing|pembiayaan|hire purchase|instal(?:l)?ment|ansuran)\b/i;

// Money in, by where it came from. Checked in this order.
const INCOME_PATTERNS: RegExp[] = [
  /\b(dividends?|dividen|distribution|agihan)\b/i,
  /\b(interest|faedah|hibah|profit paid)\b/i,
  /\b(refund|bayaran balik|pemulangan|reversal|cashback)\b/i,
  /\b(salary|gaji|payroll|elaun|allowance)\b/i,
];
const INCOME_CATEGORIES: string[] = ["dividend", "interest", "refund", "salary"];

/**
 * A category the alert's own words make certain, whatever the merchant: loan and zakat payments,
 * dividends, interest/hibah, refunds, salary. Null when the words don't say.
 */
export function classifyCategory(direction: string, text: string): string | null {
  if (direction === "expense") {
    if (ZAKAT.test(text)) return "zakat";
    if (LOAN.test(text)) return "debt";
    return null;
  }
  for (let i = 0; i < INCOME_PATTERNS.length; i++) {
    if (INCOME_PATTERNS[i].test(text)) return INCOME_CATEGORIES[i];
  }
  return null;
}

/** Common Malaysian merchants and words -> spending category; first match wins, specific entries first. */
const CATEGORY_PATTERNS: RegExp[] = [
  /\b(grab ?food|food ?panda|shopee ?food|kopi|coffee|cafe|caf[eé]|starbucks|zus|tealive|chagee|mcd|mcdonald|kfc|pizza|domino|subway|texas chicken|marrybrown|secret recipe|old town|oldtown|nasi|mamak|restoran|restaurant|bakery|burger|sushi|mixue|bubble tea|boost juice)\b/i,
  /\b(tesco|lotus'?s|aeon|mydin|giant|jaya grocer|village grocer|99 ?speed ?mart|econsave|nsk|hero market|mercato|cold storage|family ?mart|7-?eleven|kk ?mart|speedmart|pasar|grocer)/i,
  /\b(grab|petronas|shell|petron|caltex|bhpetrol|buraq|touch ?'?n ?go|tng|plus highway|toll|tol|parking|letak kereta|lrt|mrt|rapid ?kl|ktm|ets|airasia ride|maxim|indrive|myvi service|setel)\b/i,
  /\b(tnb|tenaga|unifi|tm net|maxis|celcom|digi|umobile|u mobile|yes 4g|astro|air selangor|syabas|indah water|iwk|cukai|assessment|quit rent|cukai pintu|takaful|insurans|insurance|etiqa|prudential|great eastern|allianz|aia)\b/i,
  /\b(guardian|watsons|caring|big pharmacy|alpro|pharmacy|farmasi|klinik|clinic|hospital|dental|pergigian|optical)\b/i,
  /\b(shopee|lazada|tiktok shop|zalora|uniqlo|h&m|ikea|mr ?diy|daiso|eco shop|kaison|decathlon|sephora|parkson|padini|apple store|courts|senheng|harvey norman)\b/i,
  /\b(netflix|spotify|disney|youtube|gsc|tgv|mbo|cinema|wayang|steam|playstation|xbox|bowling|karaoke)\b/i,
  /\b(airasia|malaysia airlines|batik air|firefly|agoda|booking\.com|airbnb|hotel|traveloka|klook|trip\.com)\b/i,
  /\b(school|sekolah|tuition|tuisyen|university|universiti|college|kolej|udemy|coursera|bookstore|popular|mph|kinokuniya)\b/i,
  /\b(masjid|mosque|surau|sedekah|derma|infaq|wakaf|waqf|yayasan|charity|donation)\b/i,
];
const CATEGORY_NAMES: string[] = ["food", "groceries", "transport", "bills", "health", "shopping", "entertainment", "travel", "education", "giving"];

/**
 * Best-guess spending category for an expense. Only the merchant is checked when there is one: the
 * rest of an alert names the bank or wallet itself ("Touch 'n Go"), not what was bought.
 */
export function guessCategory(merchant: string | null, text: string): string | null {
  const haystack = merchant !== null && merchant.trim() !== "" ? merchant : text;
  for (let i = 0; i < CATEGORY_PATTERNS.length; i++) {
    if (CATEGORY_PATTERNS[i].test(haystack)) return CATEGORY_NAMES[i];
  }
  return null;
}
