/**
 * BitoPro 掛單簿：它的公開 API 本身回 Access-Control-Allow-Origin: *，
 * 所以由瀏覽器直接取得，不經本站伺服器。
 */
import type { Level, OrderBook, QuoteCurrency } from "../../shared/types.js";
import { QuoteError } from "./errors.js";

const DEPTH_LIMIT = 50;

export function bitoproUrl(currency: QuoteCurrency): string {
  return `https://api.bitopro.com/v3/order-book/${currency}_twd?limit=${DEPTH_LIMIT}`;
}

/** BitoPro 的檔位是 { price, amount } 物件，價格與數量都是字串 */
function toLevels(raw: unknown): Level[] | null {
  if (!Array.isArray(raw)) return null;
  const levels: Level[] = [];
  for (const row of raw as unknown[]) {
    if (typeof row !== "object" || row === null) return null;
    const record = row as Record<string, unknown>;
    const price = Number(record.price);
    const volume = Number(record.amount);
    if (!Number.isFinite(price) || !Number.isFinite(volume)) return null;
    if (price > 0 && volume > 0) levels.push({ price, volume });
  }
  return levels;
}

/** 驗證並整理成 asks 由低到高、bids 由高到低；格式不對回 null */
export function normalizeBitopro(data: unknown): OrderBook | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  const asks = toLevels(record.asks);
  const bids = toLevels(record.bids);
  if (!asks || !bids) return null;
  asks.sort((a, b) => a.price - b.price);
  bids.sort((a, b) => b.price - a.price);
  return { asks, bids };
}

export async function fetchBitoproBook(
  currency: QuoteCurrency,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<OrderBook> {
  let res: Response;
  try {
    res = await fetchImpl(bitoproUrl(currency), { cache: "no-store", signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new QuoteError("network");
  }
  if (!res.ok) throw new QuoteError(`upstream_http_${res.status}`);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new QuoteError("upstream_invalid");
  }
  const book = normalizeBitopro(data);
  if (!book) throw new QuoteError("upstream_invalid");
  return book;
}
