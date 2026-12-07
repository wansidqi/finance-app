import { SpendingCategory, TransactionType } from "@/interface/transaction";

/** Spending categories for expenses, in picker order; "other" is always last. */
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
  other: "Others",
};

export const TRANSACTION_TYPES: TransactionType[] = [
  "income",
  "expense",
  "investment_purchase",
  "investment_sale",
  "dividend",
  "interest",
  "debt_payment",
  "zakat_payment",
];

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  income: "Income",
  expense: "Expense",
  investment_purchase: "Investment Buy",
  investment_sale: "Investment Sell",
  dividend: "Dividend",
  interest: "Interest",
  debt_payment: "Debt Payment",
  zakat_payment: "Zakat Payment",
};
