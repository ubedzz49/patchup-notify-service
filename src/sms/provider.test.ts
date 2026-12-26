import { describe, expect, it } from "vitest";
import { normalizePhone } from "./provider.js";

describe("normalizePhone", () => {
  it("accepts 10 digit numbers with or without +91", () => {
    expect(normalizePhone("9876543210")).toBe("9876543210");
    expect(normalizePhone("+91 98765 43210")).toBe("9876543210");
  });
  it("rejects numbers that are not indian mobiles", () => {
    expect(normalizePhone("12345")).toBeNull();
    expect(normalizePhone("5876543210")).toBeNull();
  });
});
