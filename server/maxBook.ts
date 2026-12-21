/**
 * MAX 掛單簿端點的伺服器邏輯（GET /api/max-book?currency=usdt|usdc）
 *
 * - 只開放兩個固定市場，參數走白名單，絕不做 `?url=` 式的通用代理
 * - 上游回應先驗證格式、整理排序後才回傳，不把 MAX 的原始內容原樣轉出
 * - 不回 Access-Control-Allow-Origin：頁面與 API 同源，其他網站在瀏覽器裡拿不到
 * - 成功結果交給 Vercel CDN 快取幾秒，訪客再多，MAX 也只會被定期打一次
 *
 * 函式區域固定在東京（vercel.json 的 regions: hnd1）：離台灣近、延遲低，實測能穩定取得 MAX 行情。
 * MAX 若拒絕連線（WAF 回 403），回 502 upstream_blocked 且不快取，見 isWafBlock。
 */
import type { ApiErrorPayload, Level, MaxBookPayload, QuoteCurrency } from "../shared/types.js";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** 報價幣種 → MAX 市場代碼 */
export const MAX_MARKETS: Readonly<Record<QuoteCurrency, string>> = {
  usdt: "usdttwd",
  usdc: "usdctwd",
};

/** 深度固定取 100 檔：參數固定，CDN 快取才不會被拆散 */
const DEPTH_LIMIT = 100;
const UPSTREAM_TIMEOUT_MS = 8000;
const USER_AGENT = "usd-exchange-quote/1.0";

/** Vercel CDN 快取秒數；過期後再給 stale 資料一小段時間，同時背景更新 */
const CDN_MAX_AGE = 3;
const CDN_STALE_WHILE_REVALIDATE = 7;

/**
 * 只接受完全相同的查詢字串 `?currency=usdt` / `?currency=usdc`。
 * Vercel CDN 以完整網址（含查詢字串）當快取鍵：若容許大小寫變化或多餘參數，
 * 任何人加個亂數參數就能讓每次請求都快取未命中、直接打到 MAX。
 * 限定成兩個固定網址，CDN 才真的只會定期向 MAX 取一次。
 */
export function parseCanonicalQuery(search: string): QuoteCurrency | null {
  if (search === "?currency=usdt") return "usdt";
  if (search === "?currency=usdc") return "usdc";
  return null;
}

/** MAX 的 WAF 拒絕特徵（地理封鎖時回 403 與這段 JSON） */
export function isWafBlock(body: string): boolean {
  return body.includes('"waf block"') || /"errorCode"\s*:\s*"15"/.test(body);
}

/** 把 MAX 的 [[價格, 數量], ...] 轉成 Level；格式不對回 null，零或負值略過 */
function toLevels(raw: unknown): Level[] | null {
  if (!Array.isArray(raw)) return null;
  const levels: Level[] = [];
  for (const row of raw as unknown[]) {
    if (!Array.isArray(row) || row.length < 2) return null;
    const price = Number(row[0]);
    const volume = Number(row[1]);
    if (!Number.isFinite(price) || !Number.isFinite(volume)) return null;
    if (price > 0 && volume > 0) levels.push({ price, volume });
  }
  return levels;
}

export interface NormalizedMaxDepth {
  asks: Level[];
  bids: Level[];
  upstreamTs: number | null;
}

/** 驗證並整理 MAX 深度資料：asks 由低到高、bids 由高到低（MAX 回傳的 asks 是倒序） */
export function normalizeMaxDepth(data: unknown): NormalizedMaxDepth | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  const asks = toLevels(record.asks);
  const bids = toLevels(record.bids);
  if (!asks || !bids) return null;
  asks.sort((a, b) => a.price - b.price);
  bids.sort((a, b) => b.price - a.price);
  // MAX 的 timestamp 單位是秒
  const upstreamTs = typeof record.timestamp === "number" ? record.timestamp * 1000 : null;
  return { asks, bids, upstreamTs };
}

function jsonError(status: number, code: string, extra: Record<string, string> = {}): Response {
  const body: ApiErrorPayload = { error: code };
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extra,
    },
  });
}

const defaultFetch: FetchLike = (input, init) => fetch(input, init);

export async function handleMaxBook(
  request: Request,
  fetchImpl: FetchLike = defaultFetch,
  now: () => number = Date.now,
): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonError(405, "method_not_allowed", { allow: "GET, HEAD" });
  }

  const url = new URL(request.url);
  const currency = parseCanonicalQuery(url.search);
  if (!currency) return jsonError(400, "bad_currency");

  const upstreamUrl = `https://max-api.maicoin.com/api/v3/depth?market=${MAX_MARKETS[currency]}&limit=${DEPTH_LIMIT}`;

  let upstream: Response;
  try {
    upstream = await fetchImpl(upstreamUrl, {
      headers: { accept: "application/json", "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return jsonError(504, "upstream_unreachable");
  }

  const text = await upstream.text();
  if (isWafBlock(text)) return jsonError(502, "upstream_blocked");
  if (upstream.status !== 200) return jsonError(502, `upstream_http_${upstream.status}`);

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return jsonError(502, "upstream_invalid");
  }
  const depth = normalizeMaxDepth(parsed);
  if (!depth) return jsonError(502, "upstream_invalid");

  const payload: MaxBookPayload = {
    exchange: "MAX",
    currency,
    asks: depth.asks,
    bids: depth.bids,
    upstreamTs: depth.upstreamTs,
    fetchedAt: now(),
  };

  return new Response(request.method === "HEAD" ? null : JSON.stringify(payload), {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      // 瀏覽器每次都重新驗證；快取只發生在 Vercel CDN
      "cache-control": "public, max-age=0, must-revalidate",
      "vercel-cdn-cache-control": `max-age=${CDN_MAX_AGE}, stale-while-revalidate=${CDN_STALE_WHILE_REVALIDATE}`,
      "x-content-type-options": "nosniff",
    },
  });
}
