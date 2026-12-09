import { base64ToBytes, bytesToBase64 } from "../base64";

describe("base64", () => {
  test("round-trips every remainder length and all byte values", () => {
    for (const n of [0, 1, 2, 3, 4, 5, 255, 256, 1000]) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 7 + 3) % 256);
      expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
    }
  });
  test("decodes known values, padded or not", () => {
    expect(Array.from(base64ToBytes("aGk="))).toEqual([104, 105]);
    expect(Array.from(base64ToBytes("aGk"))).toEqual([104, 105]);
    expect(Array.from(base64ToBytes("AAECAw=="))).toEqual([0, 1, 2, 3]);
  });
  test("rejects non-base64 characters", () => {
    expect(() => base64ToBytes("a$b=")).toThrow();
  });
});
