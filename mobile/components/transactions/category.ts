import { IncomeCategory, SpendingCategory, TransactionCategory, TransactionType } from "@/interface/transaction";
import { Ionicons } from "@expo/vector-icons";

type Glyph = keyof typeof Ionicons.glyphMap;

/** Expense categories in picker order; "other" is always last. */
export const SPENDING_CATEGORIES: SpendingCategory[] = [
  "food",
  "groceries",
  "transport",
  "bills",
  "shopping",
  "health",
  "education",
  "family",
  "entertainment",
  "travel",
  "giving",
  "debt",
  "zakat",
  "investment",
  "other",
];

/** Income categories in picker order; "other" is always last. */
export const INCOME_CATEGORIES: IncomeCategory[] = [
  "salary",
  "business",
  "dividend",
  "interest",
  "gift",
  "refund",
  "investment",
  "other",
];

export const SPENDING_CATEGORY_LABELS: Record<SpendingCategory, string> = {
  food: "Food & drinks",
  groceries: "Groceries",
  transport: "Transport",
  bills: "Bills & utilities",
  shopping: "Shopping",
  health: "Health",
  education: "Education",
  family: "Family & kids",
  entertainment: "Entertainment",
  travel: "Travel",
  giving: "Sadaqah & gifts",
  debt: "Loans & debt",
  zakat: "Zakat",
  investment: "Investing",
  other: "Others",
};

export const INCOME_CATEGORY_LABELS: Record<IncomeCategory, string> = {
  salary: "Salary",
  business: "Business & side income",
  dividend: "Dividends",
  interest: "Interest & hibah",
  gift: "Gifts received",
  refund: "Refunds & cashback",
  investment: "Investment sold",
  other: "Others",
};

export const SPENDING_CATEGORY_ICONS: Record<SpendingCategory, Glyph> = {
  food: "fast-food-outline",
  groceries: "cart-outline",
  transport: "car-outline",
  bills: "receipt-outline",
  shopping: "bag-handle-outline",
  health: "medkit-outline",
  education: "school-outline",
  family: "people-outline",
  entertainment: "film-outline",
  travel: "airplane-outline",
  giving: "heart-outline",
  debt: "card-outline",
  zakat: "moon-outline",
  investment: "trending-up-outline",
  other: "ellipsis-horizontal",
};

export const INCOME_CATEGORY_ICONS: Record<IncomeCategory, Glyph> = {
  salary: "briefcase-outline",
  business: "storefront-outline",
  dividend: "pie-chart-outline",
  interest: "cash-outline",
  gift: "gift-outline",
  refund: "return-down-back-outline",
  investment: "trending-down-outline",
  other: "ellipsis-horizontal",
};

/** The label of a category on a transaction of this type (a category means different things on each side). */
export function categoryLabel(type: TransactionType, category: TransactionCategory): string {
  if (type === "income") return INCOME_CATEGORY_LABELS[category as IncomeCategory] ?? "Others";
  return SPENDING_CATEGORY_LABELS[category as SpendingCategory] ?? "Others";
}

export const TRANSACTION_TYPES: TransactionType[] = ["income", "expense", "transfer"];

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
};
