import { CATEGORY_ANCHORS } from "./tax-relief.categories";

// Ported from parseReliefAmounts in mobile/local/lhdn-relief-sync-service.ts, without regexes
// (scriptc). Pure: HTML in, amounts out. A category it cannot confidently locate gets -1.

const SEARCH_WINDOW = 600;

function stripTags(html: string): string {
  let out = "";
  let inTag = false;
  for (let i = 0; i < html.length; i++) {
    const c = html[i];
    if (c === "<") {
      inTag = true;
      out += " ";
    } else if (c === ">" && inTag) {
      inTag = false;
    } else if (!inTag) {
      out += c;
    }
  }
  return out;
}

function collapseSpaces(s: string): string {
  let out = "";
  let prevSpace = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const space = c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === " ";
    if (space) {
      if (!prevSpace) out += " ";
      prevSpace = true;
    } else {
      out += c;
      prevSpace = false;
    }
  }
  return out;
}

export function normalizeHtml(html: string): string {
  let t = stripTags(html);
  t = t.split("&nbsp;").join(" ").split("&NBSP;").join(" ");
  t = t.split("&amp;").join("&").split("&AMP;").join("&");
  t = t.split("&#8217;").join("'").split("&rsquo;").join("'").split("&RSQUO;").join("'");
  return collapseSpaces(t).toLowerCase();
}

function isDigit(c: string): boolean {
  return c >= "0" && c <= "9";
}

function isWord(c: string): boolean {
  return isDigit(c) || (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
}

/**
 * The first amount with a thousands comma (1,000 / 10,000). Requiring the comma keeps list
 * markers like "1." or "2." from being read as an amount; every relief is >= RM1,000.
 */
export function firstAmount(text: string): number {
  let i = 0;
  while (i < text.length) {
    if (!isDigit(text[i]) || (i > 0 && isWord(text[i - 1]))) {
      i++;
      continue;
    }
    let j = i;
    while (j < text.length && isDigit(text[j])) j++;
    const lead = j - i;
    let groups = 0;
    let end = j;
    while (end + 3 < text.length + 0 && text[end] === "," && isDigit(text[end + 1]) && isDigit(text[end + 2]) && isDigit(text[end + 3])) {
      groups++;
      end += 4;
    }
    if (lead <= 3 && groups >= 1 && (end >= text.length || !isWord(text[end]))) {
      return Number(text.slice(i, end).split(",").join(""));
    }
    i = j;
  }
  return -1;
}

/** One amount per category (the order of TAX_RELIEF_CATEGORIES); -1 where the anchor or amount was not found. */
export function parseReliefAmounts(html: string): number[] {
  const text = normalizeHtml(html);
  const out: number[] = [];
  for (const anchor of CATEGORY_ANCHORS) {
    const at = text.indexOf(anchor);
    if (at === -1) {
      out.push(-1);
      continue;
    }
    out.push(firstAmount(text.slice(at, at + anchor.length + SEARCH_WINDOW)));
  }
  return out;
}
