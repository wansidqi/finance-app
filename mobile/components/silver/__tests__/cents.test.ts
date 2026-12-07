import { applyCentsEdit, displayMoney, normalizeMoney } from "@/components/silver/cents";

/** Simulates typing each key into the field as the user sees it. */
function type(keys: string, start = "", allowNegative = false): string {
  let value = start;
  for (const key of keys) {
    value = key === "⌫"
      ? applyCentsEdit(displayMoney(value).slice(0, -1), allowNegative)
      : applyCentsEdit(displayMoney(value) + key, allowNegative);
  }
  return value;
}

describe("cents-first money entry", () => {
  it("fills digits from the right", () => {
    expect(type("1")).toBe("0.01");
    expect(type("100")).toBe("1.00");
    expect(type("100000")).toBe("1000.00");
    expect(type("123456")).toBe("1234.56");
  });

  it("ignores leading zeros and clears to empty", () => {
    expect(type("0")).toBe("");
    expect(type("005")).toBe("0.05");
    expect(type("5⌫")).toBe("");
  });

  it("backspace shifts right", () => {
    expect(type("12345⌫")).toBe("12.34");
    expect(type("⌫", "1500")).toBe("150.00");
  });

  it("continues from an unformatted stored value", () => {
    expect(type("1", "1500")).toBe("15000.01");
    expect(type("1", "12.5")).toBe("125.01");
  });

  it("toggles the sign only when allowed", () => {
    expect(type("-500", "", true)).toBe("-5.00");
    expect(type("500-", "", true)).toBe("-5.00");
    expect(type("500--", "", true)).toBe("5.00");
    expect(type("-500", "", false)).toBe("5.00");
  });

  it("formats for display with thousands separators", () => {
    expect(displayMoney("1234567.8")).toBe("1,234,567.80");
    expect(displayMoney("-1500")).toBe("-1,500.00");
    expect(displayMoney("")).toBe("");
    expect(displayMoney("-")).toBe("-");
    expect(normalizeMoney("1,234.5")).toBe("1234.50");
  });
});
