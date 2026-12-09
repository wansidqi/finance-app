// Ported from mobile/interface/tax-relief.ts. Caps are only starting points: LHDN revises them
// each Budget, so they are seeded into tax_relief_caps the first time a year is opened and the
// stored row is the source of truth after that.

export const TAX_RELIEF_CATEGORIES: string[] = [
  "lifestyle", "lifestyle_sports", "medical_self_spouse_child", "medical_parents", "education_fees",
  "life_insurance_epf", "prs", "sspn", "disabled_equipment", "breastfeeding_equipment", "childcare", "ev_charging",
];

export const TAX_RELIEF_LABELS: string[] = [
  "Lifestyle (books, devices, internet, courses)",
  "Lifestyle — Sports Equipment & Activities",
  "Medical (Self/Spouse/Child)",
  "Parents' Medical & Care",
  "Education Fees (Self)",
  "Life Insurance & EPF",
  "PRS & Deferred Annuity",
  "SSPN Net Deposit",
  "Disabled Individual — Equipment",
  "Breastfeeding Equipment",
  "Child Care Fees",
  "EV Charging Facility",
];

export const DEFAULT_CAPS: number[] = [2500, 1000, 10000, 8000, 7000, 7000, 3000, 8000, 6000, 1000, 3000, 2500];

/** Anchor phrases unique to each relief's row on hasil.gov.my (verified against YA2025), same order as the categories. */
export const CATEGORY_ANCHORS: string[] = [
  "purchase or subscription of books",
  "purchase of sports equipment",
  "serious diseases for self, spouse or child",
  "parents and grandparents",
  "education fees (self)",
  "life insurance and epf",
  "private retirement scheme",
  "skim simpanan pendidikan nasional",
  "basic supporting equipment for disabled",
  "purchase of breastfeeding equipment",
  "child care fees to a registered child care centre",
  "charging facilities for electric vehicle",
];

export function categoryIndex(key: string): number {
  return TAX_RELIEF_CATEGORIES.indexOf(key);
}
