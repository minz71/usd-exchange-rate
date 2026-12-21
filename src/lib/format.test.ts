import { describe, expect, it } from "vitest";
import { formatNumber, parseAmount, sanitizeAmountInput } from "./format.js";

describe("formatNumber", () => {
  it("加千分位並限制小數位", () => {
    expect(formatNumber(33114.56789, 2)).toBe("33,114.57");
    expect(formatNumber(1000, 4)).toBe("1,000");
  });

  it("null、NaN、Infinity 顯示為「—」", () => {
    for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(formatNumber(v, 2)).toBe("—");
    }
  });
});

describe("sanitizeAmountInput", () => {
  it("只留數字與第一個小數點", () => {
    expect(sanitizeAmountInput("1,000.5")).toBe("1000.5");
    expect(sanitizeAmountInput("1.2.3")).toBe("1.23");
    expect(sanitizeAmountInput("abc")).toBe("");
  });

  it("全形數字轉半形", () => {
    expect(sanitizeAmountInput("１２３．５")).toBe("123.5");
  });
});

describe("parseAmount", () => {
  it("空白或不合法回 0", () => {
    expect(parseAmount("")).toBe(0);
    expect(parseAmount(".")).toBe(0);
    expect(parseAmount("12.5")).toBe(12.5);
  });
});
