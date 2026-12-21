/** 千分位格式化；非有限數字顯示為「—」 */
export function formatNumber(value: number | null | undefined, maxDecimals: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

/** 數量輸入框只保留數字與第一個小數點（也接受全形數字與逗號分隔的貼上） */
export function sanitizeAmountInput(raw: string): string {
  const halfWidth = raw.replace(/[０-９．]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
  );
  const digits = halfWidth.replace(/[^0-9.]/g, "");
  const [head = "", ...rest] = digits.split(".");
  return rest.length > 0 ? `${head}.${rest.join("")}` : head;
}

/** 把輸入字串轉成數量；空白或不合法回 0 */
export function parseAmount(text: string): number {
  const value = Number.parseFloat(text);
  return Number.isFinite(value) && value > 0 ? value : 0;
}
