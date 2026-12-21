# 嵌入部落格文章

報價工具可以用 iframe 嵌進 blog.minz.li 的文章。網址加上 `?embed=1` 就是嵌入模式：

- 背景透明，不顯示工具自己的標題（文章本身已有標題），卡片寬度跟著文章欄寬
- 深淺色跟著部落格的 `<html data-theme>` 切換，由父頁面用 postMessage 通知
- 內容高度變化（例如展開吃單明細）時通知父頁面，iframe 高度隨之調整

只有 `vercel.json` 的 `frame-ancestors` 列出的來源可以嵌入（目前是 `https://blog.minz.li` 與部落格本機開發的 `http://localhost:4321`）。要開放其他網域，`frame-ancestors` 與 `src/lib/embed.ts` 的 `ALLOWED_PARENTS` 要一起改。

## 部落格端的片段

`ORIGIN` 換成正式網址；網域改了（例如加了自訂網域）這裡也要跟著改。

```html
<iframe
  id="usd-exchange-rate"
  src="https://usd-exchange-ten.vercel.app/?embed=1"
  title="台幣 ⇄ 穩定幣報價試算"
  loading="lazy"
  style="display: block; width: 100%; height: 520px; border: 0"
></iframe>
<script>
  (() => {
    const ORIGIN = "https://usd-exchange-ten.vercel.app";
    const frame = document.getElementById("usd-exchange-rate");
    const theme = () => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    const send = () =>
      frame.contentWindow?.postMessage({ type: "usd-exchange-rate:theme", theme: theme() }, ORIGIN);
    addEventListener("message", (event) => {
      if (event.origin !== ORIGIN || event.source !== frame.contentWindow) return;
      if (event.data?.type === "usd-exchange-rate:ready") send();
      if (event.data?.type === "usd-exchange-rate:height")
        frame.style.height = `${event.data.height}px`;
    });
    new MutationObserver(send).observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
  })();
</script>
```

部落格用 Astro 的頁面切換（view transitions），換頁後 script 是否重跑、監聽器會不會重複掛，要看放的位置；包成部落格裡的 Astro 元件最穩。

## 訊息格式

| 方向      | 訊息                                                            |
| --------- | --------------------------------------------------------------- |
| 父 → 工具 | `{ type: "usd-exchange-rate:theme", theme: "light" \| "dark" }` |
| 工具 → 父 | `{ type: "usd-exchange-rate:ready" }`：載入完成，請送主題       |
| 工具 → 父 | `{ type: "usd-exchange-rate:height", height }`：內容高度（px）  |

未嵌入時（直接開網址）預設跟系統深淺色；`?theme=light` 或 `?theme=dark` 可以固定主題。

## 本機測試

`pnpm dev` 後開 <http://localhost:5173/dev/embed-test.html>：模擬文章頁，有切換深淺色的按鈕（只由 dev server 提供，不會進 build）。
