/** 取得行情失敗時的錯誤，code 與 /api 回傳的 error 欄位一致 */
export class QuoteError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.name = "QuoteError";
    this.code = code;
  }
}

/** 錯誤代碼 → 顯示給使用者的說明 */
export function describeError(error: unknown): string {
  const code = error instanceof QuoteError ? error.code : "unknown";
  if (code === "upstream_blocked") {
    return "交易所拒絕了伺服器所在地區的請求（地理封鎖），暫時無法取得行情。";
  }
  if (code === "upstream_unreachable" || code === "network") {
    return "連不上行情來源，請稍後再試。";
  }
  if (code === "upstream_invalid") return "行情來源回傳的資料格式有誤。";
  if (code.startsWith("upstream_http_")) {
    return `行情來源暫時有問題（HTTP ${code.slice("upstream_http_".length)}）。`;
  }
  return "取得行情時發生未預期的錯誤。";
}
