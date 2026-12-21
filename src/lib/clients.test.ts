import { describe, expect, it, vi } from "vitest";
import { bitoproUrl, fetchBitoproBook, normalizeBitopro } from "./bitopro.js";
import { describeError, QuoteError } from "./errors.js";
import { fetchMaxBook } from "./maxClient.js";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("BitoPro", () => {
  it("網址只由白名單幣種組成", () => {
    expect(bitoproUrl("usdt")).toBe("https://api.bitopro.com/v3/order-book/usdt_twd?limit=50");
  });

  it("整理 { price, amount } 並排序，略過零數量", () => {
    const book = normalizeBitopro({
      asks: [
        { price: "33.2", amount: "5" },
        { price: "33.1", amount: "10" },
        { price: "33.3", amount: "0" },
      ],
      bids: [
        { price: "32.9", amount: "1" },
        { price: "33.0", amount: "2" },
      ],
    });
    expect(book).toEqual({
      asks: [
        { price: 33.1, volume: 10 },
        { price: 33.2, volume: 5 },
      ],
      bids: [
        { price: 33, volume: 2 },
        { price: 32.9, volume: 1 },
      ],
    });
  });

  it("格式錯誤回 null", () => {
    expect(normalizeBitopro({ asks: [{ price: "x", amount: "1" }], bids: [] })).toBeNull();
    expect(normalizeBitopro({ asks: [] })).toBeNull();
    expect(normalizeBitopro("nope")).toBeNull();
  });

  it("HTTP 錯誤與網路錯誤轉成 QuoteError", async () => {
    const http500 = vi.fn(async () => json({}, 500)) as unknown as typeof fetch;
    await expect(fetchBitoproBook("usdt", undefined, http500)).rejects.toMatchObject({
      code: "upstream_http_500",
    });
    const offline = vi.fn(async () => {
      throw new TypeError("offline");
    }) as unknown as typeof fetch;
    await expect(fetchBitoproBook("usdt", undefined, offline)).rejects.toMatchObject({
      code: "network",
    });
  });
});

describe("fetchMaxBook", () => {
  it("沿用 /api 回的錯誤代碼", async () => {
    const blocked = vi.fn(async () =>
      json({ error: "upstream_blocked" }, 502),
    ) as unknown as typeof fetch;
    await expect(fetchMaxBook("usdt", undefined, blocked)).rejects.toMatchObject({
      code: "upstream_blocked",
    });
  });

  it("成功時回傳 payload，並帶正確的查詢參數", async () => {
    const payload = {
      exchange: "MAX",
      currency: "usdc",
      asks: [],
      bids: [],
      upstreamTs: null,
      fetchedAt: 1,
    };
    const ok = vi.fn(async () => json(payload)) as unknown as typeof fetch;
    await expect(fetchMaxBook("usdc", undefined, ok)).resolves.toEqual(payload);
    expect(vi.mocked(ok).mock.calls[0]?.[0]).toBe("/api/max-book?currency=usdc");
  });

  it("回應不是預期格式時視為資料錯誤", async () => {
    const weird = vi.fn(async () => json({ hello: 1 })) as unknown as typeof fetch;
    await expect(fetchMaxBook("usdt", undefined, weird)).rejects.toMatchObject({
      code: "upstream_invalid",
    });
  });
});

describe("describeError", () => {
  it("地理封鎖與 HTTP 錯誤有對應說明", () => {
    expect(describeError(new QuoteError("upstream_blocked"))).toContain("地理封鎖");
    expect(describeError(new QuoteError("upstream_http_503"))).toContain("503");
    expect(describeError(new Error("x"))).toContain("未預期");
  });
});
