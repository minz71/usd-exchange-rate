/**
 * Vercel 函式入口：GET /api/max-book?currency=usdt|usdc
 * 邏輯都在 server/maxBook.ts，這裡只負責接上 Vercel 的 Web 標準處理器。
 */
import { handleMaxBook } from "../server/maxBook.js";

export function GET(request: Request): Promise<Response> {
  return handleMaxBook(request);
}
