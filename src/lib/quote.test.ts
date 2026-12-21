import { describe, expect, it } from "vitest";
import { bestPrices, walkBook } from "./quote.js";

const ASKS = [
  { price: 33.1, volume: 100 },
  { price: 33.2, volume: 50 },
  { price: 33.5, volume: 10 },
];

describe("walkBook", () => {
  it("一檔就吃完時均價等於該檔價格", () => {
    const r = walkBook(ASKS, 40);
    expect(r.filled).toBe(40);
    expect(r.twd).toBeCloseTo(1324);
    expect(r.avgPrice).toBeCloseTo(33.1);
    expect(r.unfilled).toBe(0);
    expect(r.fills).toEqual([{ price: 33.1, volume: 40 }]);
  });

  it("跨檔時依序吃單並加權平均", () => {
    const r = walkBook(ASKS, 130);
    expect(r.fills).toEqual([
      { price: 33.1, volume: 100 },
      { price: 33.2, volume: 30 },
    ]);
    expect(r.twd).toBeCloseTo(3310 + 996);
    expect(r.avgPrice).toBeCloseTo((3310 + 996) / 130);
  });

  it("深度不足時回報吃不到的數量", () => {
    const r = walkBook(ASKS, 200);
    expect(r.filled).toBe(160);
    expect(r.unfilled).toBe(40);
  });

  it("數量為 0、負數或非數字時不成交", () => {
    for (const amount of [0, -5, Number.NaN]) {
      const r = walkBook(ASKS, amount);
      expect(r).toEqual({ filled: 0, twd: 0, avgPrice: null, unfilled: 0, fills: [] });
    }
  });

  it("空掛單簿時全部吃不到", () => {
    const r = walkBook([], 10);
    expect(r.avgPrice).toBeNull();
    expect(r.unfilled).toBe(10);
  });

  it("浮點殘量不會被誤判為深度不足", () => {
    const r = walkBook(
      [
        { price: 1, volume: 0.1 },
        { price: 1, volume: 0.2 },
      ],
      0.3,
    );
    expect(r.unfilled).toBe(0);
  });
});

describe("bestPrices", () => {
  it("取 bids 與 asks 的第一檔，空的回 null", () => {
    expect(bestPrices({ asks: ASKS, bids: [{ price: 33, volume: 1 }] })).toEqual({
      bid: 33,
      ask: 33.1,
    });
    expect(bestPrices({ asks: [], bids: [] })).toEqual({ bid: null, ask: null });
  });
});
