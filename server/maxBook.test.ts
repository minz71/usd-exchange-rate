import { describe, expect, it, vi } from "vitest";
import type { MaxBookPayload } from "../shared/types.js";
import {
  handleMaxBook,
  isWafBlock,
  normalizeMaxDepth,
  parseCanonicalQuery,
  type FetchLike,
} from "./maxBook.js";

const ORIGIN = "https://quote.example";
// MAX 實際回傳的 asks 是由高到低
const DEPTH_BODY = JSON.stringify({
  timestamp: 1797472952,
  asks: [
    ["33.127", "27.17"],
    ["33.114", "29812.84"],
  ],
  bids: [
    ["33.106", "15.11"],
    ["33.113", "6043.56"],
  ],
});
const WAF_BODY = JSON.stringify({ errorCode: "15", country: "HK", description: "waf block" });

const okFetch = () => vi.fn<FetchLike>(async () => new Response(DEPTH_BODY, { status: 200 }));
const req = (query: string, method = "GET") =>
  new Request(`${ORIGIN}/api/max-book${query}`, { method });

describe("parseCanonicalQuery", () => {
  it("只接受完全相同的兩種查詢字串", () => {
    expect(parseCanonicalQuery("?currency=usdt")).toBe("usdt");
    expect(parseCanonicalQuery("?currency=usdc")).toBe("usdc");
  });

  it("大小寫、多餘參數、順序或編碼不同都拒絕，避免拆散 CDN 快取", () => {
    for (const bad of [
      "",
      "?currency=USDT",
      "?currency=usdt&x=123",
      "?x=1&currency=usdt",
      "?currency=usdt&",
      "?currency=%75sdt",
      "?currency=btc",
    ]) {
      expect(parseCanonicalQuery(bad)).toBeNull();
    }
  });
});

describe("isWafBlock", () => {
  it("辨識 MAX 地理封鎖的回應", () => {
    expect(isWafBlock(WAF_BODY)).toBe(true);
    expect(isWafBlock('{ "errorCode": "15" }')).toBe(true);
    expect(isWafBlock(DEPTH_BODY)).toBe(false);
  });
});

describe("normalizeMaxDepth", () => {
  it("asks 由低到高、bids 由高到低，數字字串轉成數字，時間轉毫秒", () => {
    expect(normalizeMaxDepth(JSON.parse(DEPTH_BODY))).toEqual({
      asks: [
        { price: 33.114, volume: 29812.84 },
        { price: 33.127, volume: 27.17 },
      ],
      bids: [
        { price: 33.113, volume: 6043.56 },
        { price: 33.106, volume: 15.11 },
      ],
      upstreamTs: 1797472952000,
    });
  });

  it("略過零數量的檔位，格式錯誤則整體拒絕", () => {
    expect(normalizeMaxDepth({ asks: [["33.1", "0"]], bids: [] })?.asks).toEqual([]);
    expect(normalizeMaxDepth({ asks: [["abc", "1"]], bids: [] })).toBeNull();
    expect(normalizeMaxDepth({ asks: [], bids: "x" })).toBeNull();
    expect(normalizeMaxDepth({ asks: [] })).toBeNull();
    expect(normalizeMaxDepth(null)).toBeNull();
  });
});

describe("handleMaxBook", () => {
  it("成功時回整理過的 JSON，只讓 Vercel CDN 快取，且不帶 CORS 頭", async () => {
    const fetchImpl = okFetch();
    const res = await handleMaxBook(req("?currency=usdc"), fetchImpl, () => 42);
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://max-api.maicoin.com/api/v3/depth?market=usdctwd&limit=100",
      expect.anything(),
    );
    const body = (await res.json()) as MaxBookPayload;
    expect(body.exchange).toBe("MAX");
    expect(body.currency).toBe("usdc");
    expect(body.fetchedAt).toBe(42);
    expect(body.asks[0]?.price).toBe(33.114);
    expect(res.headers.get("vercel-cdn-cache-control")).toContain("max-age=3");
    expect(res.headers.get("cache-control")).toContain("max-age=0");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("帶多餘查詢參數（可用來繞過 CDN 快取）回 400，且不打上游", async () => {
    const fetchImpl = okFetch();
    const res = await handleMaxBook(req("?currency=usdt&nocache=1797472952"), fetchImpl);
    expect(res.status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("幣種不在白名單回 400，且不打上游", async () => {
    const fetchImpl = okFetch();
    const res = await handleMaxBook(req("?currency=btc"), fetchImpl);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_currency" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("地理封鎖回 502 upstream_blocked，錯誤不快取", async () => {
    const blocked = vi.fn<FetchLike>(async () => new Response(WAF_BODY, { status: 403 }));
    const res = await handleMaxBook(req("?currency=usdt"), blocked);
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "upstream_blocked" });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("vercel-cdn-cache-control")).toBeNull();
  });

  it("上游非 200 或格式錯誤回 502", async () => {
    const status503 = vi.fn<FetchLike>(async () => new Response("oops", { status: 503 }));
    expect(await (await handleMaxBook(req("?currency=usdt"), status503)).json()).toEqual({
      error: "upstream_http_503",
    });
    const html = vi.fn<FetchLike>(async () => new Response("<html>", { status: 200 }));
    expect(await (await handleMaxBook(req("?currency=usdt"), html)).json()).toEqual({
      error: "upstream_invalid",
    });
  });

  it("上游連不上回 504", async () => {
    const down = vi.fn<FetchLike>(async () => {
      throw new TypeError("network");
    });
    expect((await handleMaxBook(req("?currency=usdt"), down)).status).toBe(504);
  });

  it("只接受 GET / HEAD，HEAD 不帶 body", async () => {
    const post = await handleMaxBook(req("?currency=usdt", "POST"), okFetch());
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");

    const head = await handleMaxBook(req("?currency=usdt", "HEAD"), okFetch());
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
  });
});
