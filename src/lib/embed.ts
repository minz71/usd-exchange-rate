/**
 * 深淺色主題與 iframe 嵌入
 *
 * 主題優先順序：父頁面傳來的訊息 > 網址的 ?theme= > 系統設定（並隨系統即時切換）。
 * 結果寫在 <html data-theme>，跟部落格同一套慣例；CSS 只看這個屬性。
 *
 * 嵌入（?embed=1）時與父頁面用 postMessage 溝通，訊息格式：
 *   父 → 本頁 { type: "usd-exchange-rate:theme", theme: "light" | "dark" }
 *   本頁 → 父 { type: "usd-exchange-rate:ready" }                 載入完成，請父頁面送主題
 *   本頁 → 父 { type: "usd-exchange-rate:height", height: number } 內容高度（px），供父頁面調 iframe 高度
 * 只接受 ALLOWED_PARENTS 來源、且確實來自 window.parent 的訊息；送出的訊息也只送往這些來源。
 */

export type Theme = "light" | "dark";

export const MESSAGE_PREFIX = "usd-exchange-rate:";

/** 允許嵌入本工具的頁面來源；要改的話 vercel.json 的 frame-ancestors 也要一起改 */
export const ALLOWED_PARENTS: readonly string[] = [
  "https://blog.minz.li",
  // 部落格本機開發（astro dev）
  "http://localhost:4321",
];

export function parseTheme(value: unknown): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

export function isAllowedParent(origin: string, selfOrigin: string): boolean {
  return origin === selfOrigin || ALLOWED_PARENTS.includes(origin);
}

/** 從父頁面訊息取出主題；格式不符就回 null */
export function themeFromMessage(data: unknown): Theme | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as Record<string, unknown>;
  if (record.type !== `${MESSAGE_PREFIX}theme`) return null;
  return parseTheme(record.theme);
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
}

/**
 * 在渲染前呼叫：決定初始主題、標記嵌入模式，並開始監聽系統主題與父頁面訊息。
 * 回傳是否為嵌入模式。
 */
export function initThemeAndEmbed(): boolean {
  const params = new URLSearchParams(location.search);
  const embedded = params.get("embed") === "1" && window.parent !== window;
  const root = document.documentElement;
  if (embedded) root.dataset.embed = "";

  // 一旦有人明確指定（網址或父頁面），就不再跟著系統設定變
  let pinned = false;
  const fromParam = parseTheme(params.get("theme"));
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  if (fromParam) {
    pinned = true;
    applyTheme(fromParam);
  } else {
    applyTheme(media.matches ? "dark" : "light");
  }
  media.addEventListener("change", (event) => {
    if (!pinned) applyTheme(event.matches ? "dark" : "light");
  });

  if (!embedded) return false;

  const targets = [...new Set([...ALLOWED_PARENTS, location.origin])];
  // 父頁面來源不明，對每個允許的來源各送一次；來源不符的瀏覽器會直接丟棄，不會外流
  const post = (message: Record<string, unknown>) => {
    for (const origin of targets) window.parent.postMessage(message, origin);
  };

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || !isAllowedParent(event.origin, location.origin)) return;
    const theme = themeFromMessage(event.data);
    if (theme) {
      pinned = true;
      applyTheme(theme);
    }
  });

  let lastHeight = 0;
  const observer = new ResizeObserver(() => {
    const height = Math.ceil(document.body.getBoundingClientRect().height);
    if (height === lastHeight) return;
    lastHeight = height;
    post({ type: `${MESSAGE_PREFIX}height`, height });
  });
  observer.observe(document.body);
  post({ type: `${MESSAGE_PREFIX}ready` });
  return true;
}
