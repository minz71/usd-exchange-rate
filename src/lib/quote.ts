import type { Level } from "../../shared/types.js";

/** 小於這個數量視為已成交完畢，避免浮點誤差留下 1e-15 這種殘量 */
const EPSILON = 1e-9;

export interface Fill {
  price: number;
  volume: number;
}

export interface QuoteResult {
  /** 實際吃到的幣量 */
  filled: number;
  /** 對應的台幣總額 */
  twd: number;
  /** 成交均價；一檔都沒吃到時為 null */
  avgPrice: number | null;
  /** 深度不足、吃不到的幣量 */
  unfilled: number;
  /** 逐檔吃單明細 */
  fills: Fill[];
}

/**
 * 依序吃掛單簿，算出要買／賣 `amount` 枚幣的台幣總額與均價。
 * 買入傳 asks（由低到高），賣出傳 bids（由高到低）；排序由呼叫端保證。
 */
export function walkBook(levels: readonly Level[], amount: number): QuoteResult {
  const fills: Fill[] = [];
  let remaining = Number.isFinite(amount) && amount > 0 ? amount : 0;
  let filled = 0;
  let twd = 0;

  for (const level of levels) {
    if (remaining <= EPSILON) break;
    const take = Math.min(level.volume, remaining);
    if (take <= 0) continue;
    fills.push({ price: level.price, volume: take });
    filled += take;
    twd += take * level.price;
    remaining -= take;
  }

  return {
    filled,
    twd,
    avgPrice: filled > 0 ? twd / filled : null,
    unfilled: remaining > EPSILON ? remaining : 0,
    fills,
  };
}

/** 最佳買價（bids 第一檔）與最佳賣價（asks 第一檔） */
export function bestPrices(book: { asks: readonly Level[]; bids: readonly Level[] }): {
  bid: number | null;
  ask: number | null;
} {
  return { bid: book.bids[0]?.price ?? null, ask: book.asks[0]?.price ?? null };
}
