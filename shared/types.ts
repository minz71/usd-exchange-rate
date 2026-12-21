/** 前端與 /api 共用的型別 */

/** 報價幣種：只做 TWD 計價的穩定幣 */
export type QuoteCurrency = "usdt" | "usdc";

export const QUOTE_CURRENCIES: readonly QuoteCurrency[] = ["usdt", "usdc"];

/** 掛單簿的一檔：價格（TWD）與數量（幣） */
export interface Level {
  price: number;
  volume: number;
}

/** 已整理的掛單簿：asks 由低到高、bids 由高到低 */
export interface OrderBook {
  asks: Level[];
  bids: Level[];
}

/** GET /api/max-book 成功回應 */
export interface MaxBookPayload extends OrderBook {
  exchange: "MAX";
  currency: QuoteCurrency;
  /** MAX 回報的行情時間（毫秒），無則 null */
  upstreamTs: number | null;
  /** 本站伺服器取得資料的時間（毫秒） */
  fetchedAt: number;
}

/** /api 失敗回應 */
export interface ApiErrorPayload {
  error: string;
}
