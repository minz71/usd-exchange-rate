/** MAX 掛單簿：經本站 /api/max-book 取得（MAX 沒開 CORS，且會封鎖部分地區） */
import type { MaxBookPayload, QuoteCurrency } from "../../shared/types.js";
import { QuoteError } from "./errors.js";

function isPayload(data: unknown): data is MaxBookPayload {
  if (typeof data !== "object" || data === null) return false;
  const record = data as Record<string, unknown>;
  return record.exchange === "MAX" && Array.isArray(record.asks) && Array.isArray(record.bids);
}

function errorCode(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const value = (data as Record<string, unknown>).error;
  return typeof value === "string" ? value : null;
}

export async function fetchMaxBook(
  currency: QuoteCurrency,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<MaxBookPayload> {
  let res: Response;
  try {
    res = await fetchImpl(`/api/max-book?currency=${currency}`, { signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new QuoteError("network");
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // 非 JSON 回應交給下方判斷
  }
  if (!res.ok) throw new QuoteError(errorCode(data) ?? `upstream_http_${res.status}`);
  if (!isPayload(data)) throw new QuoteError("upstream_invalid");
  return data;
}
