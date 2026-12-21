import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import { createStore } from "solid-js/store";
import { QUOTE_CURRENCIES, type OrderBook, type QuoteCurrency } from "../shared/types.js";
import { fetchBitoproBook } from "./lib/bitopro.js";
import { describeError } from "./lib/errors.js";
import { formatNumber, parseAmount, sanitizeAmountInput } from "./lib/format.js";
import { fetchMaxBook } from "./lib/maxClient.js";
import { bestPrices, walkBook } from "./lib/quote.js";

type Exchange = "MAX" | "BitoPro";
type Side = "buy" | "sell";

interface BookState {
  book: OrderBook | null;
  error: string | null;
  /**
   * 這份行情的取得時間：MAX 用本站伺服器向 MAX 取資料的時間（CDN 快取下可能比瀏覽器收到時早幾秒），
   * BitoPro 與錯誤則用瀏覽器收到的時間
   */
  dataTime: number | null;
}

/** 顯示順序：BitoPro 在左（預設），MAX 在右 */
const EXCHANGES: readonly Exchange[] = ["BitoPro", "MAX"];
const QUICK_AMOUNTS = [100, 500, 1000, 3000];
const REFRESH_OPTIONS = [
  { seconds: 10, label: "10 秒更新" },
  { seconds: 30, label: "30 秒更新" },
  { seconds: 60, label: "60 秒更新" },
  { seconds: 0, label: "暫停更新" },
];
const SIDES: readonly { value: Side; label: string }[] = [
  { value: "buy", label: "我要買" },
  { value: "sell", label: "我要賣" },
];

const emptyBook = (): BookState => ({ book: null, error: null, dataTime: null });

export function App() {
  const [exchange, setExchange] = createSignal<Exchange>("BitoPro");
  const [side, setSide] = createSignal<Side>("buy");
  const [currency, setCurrency] = createSignal<QuoteCurrency>("usdt");
  const [amountText, setAmountText] = createSignal("1000");
  const [refreshSeconds, setRefreshSeconds] = createSignal(30);
  const [countdown, setCountdown] = createSignal(30);
  const [now, setNow] = createSignal(Date.now());
  const [fetching, setFetching] = createSignal(false);
  const [detailOpen, setDetailOpen] = createSignal(false);
  const [books, setBooks] = createStore<Record<Exchange, BookState>>({
    MAX: emptyBook(),
    BitoPro: emptyBook(),
  });

  let controller: AbortController | null = null;

  async function refresh() {
    controller?.abort();
    const current = new AbortController();
    controller = current;
    const ccy = currency();
    setFetching(true);

    const results = await Promise.allSettled([
      fetchMaxBook(ccy, current.signal),
      fetchBitoproBook(ccy, current.signal),
    ]);
    // 期間換了幣種或手動重新整理：丟棄這次較舊的結果
    if (current.signal.aborted) return;

    const receivedAt = Date.now();
    const [maxResult, bitoproResult] = results;
    if (maxResult.status === "fulfilled") {
      setBooks("MAX", { book: maxResult.value, error: null, dataTime: maxResult.value.fetchedAt });
    } else {
      setBooks("MAX", {
        book: null,
        error: describeError(maxResult.reason),
        dataTime: receivedAt,
      });
    }
    if (bitoproResult.status === "fulfilled") {
      setBooks("BitoPro", { book: bitoproResult.value, error: null, dataTime: receivedAt });
    } else {
      setBooks("BitoPro", {
        book: null,
        error: describeError(bitoproResult.reason),
        dataTime: receivedAt,
      });
    }
    setFetching(false);
    setCountdown(refreshSeconds());
  }

  // 換幣種時清掉舊幣種的掛單簿再重抓；初次載入也走這裡
  createEffect(
    on(currency, () => {
      setBooks({ MAX: emptyBook(), BitoPro: emptyBook() });
      void refresh();
    }),
  );

  onMount(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      if (refreshSeconds() === 0 || fetching()) return;
      const next = countdown() - 1;
      if (next <= 0) void refresh();
      else setCountdown(next);
    }, 1000);
    onCleanup(() => {
      clearInterval(timer);
      controller?.abort();
    });
  });

  const amount = createMemo(() => parseAmount(amountText()));
  const selected = () => books[exchange()];
  const quote = createMemo(() => {
    const book = selected().book;
    if (!book || amount() <= 0) return null;
    return walkBook(side() === "buy" ? book.asks : book.bids, amount());
  });
  const ccyLabel = () => currency().toUpperCase();

  function onRefreshChange(seconds: number) {
    setRefreshSeconds(seconds);
    if (seconds > 0) setCountdown(seconds);
  }

  function statusText(): string {
    if (fetching()) return "更新中…";
    // 顯示目前選中交易所的資料新舊；伺服器與瀏覽器時鐘若有些微誤差，負值一律當 0
    const time = selected().dataTime;
    const ago = time === null ? "—" : `${Math.max(0, Math.round((now() - time) / 1000))} 秒前`;
    const next = refreshSeconds() > 0 ? `${countdown()} 秒後自動更新` : "自動更新已暫停";
    return `${exchange()} 資料 ${ago} · ${next}`;
  }

  return (
    <main class="tool">
      <h1 class="tool-title">台幣 ⇄ 穩定幣報價試算</h1>

      <div class="choice-row">
        <div class="seg" role="group" aria-label="交易所">
          <For each={EXCHANGES}>
            {(name) => (
              <button
                type="button"
                class="seg-btn"
                data-active={exchange() === name}
                aria-pressed={exchange() === name}
                onClick={() => setExchange(name)}
              >
                {name}
              </button>
            )}
          </For>
        </div>

        <div class="seg" role="group" aria-label="買賣方向">
          <For each={SIDES}>
            {(item) => (
              <button
                type="button"
                class="seg-btn"
                data-side={item.value}
                data-active={side() === item.value}
                aria-pressed={side() === item.value}
                onClick={() => setSide(item.value)}
              >
                {item.label}
              </button>
            )}
          </For>
        </div>
      </div>

      <div class="field">
        <label class="field-label" for="amount">
          數量
        </label>
        <div class="field-input">
          <input
            id="amount"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            value={amountText()}
            onInput={(e) => {
              const cleaned = sanitizeAmountInput(e.currentTarget.value);
              if (cleaned !== e.currentTarget.value) e.currentTarget.value = cleaned;
              setAmountText(cleaned);
            }}
          />
          <div class="ccy" role="group" aria-label="幣種">
            <For each={QUOTE_CURRENCIES}>
              {(ccy) => (
                <button
                  type="button"
                  class="ccy-btn"
                  data-active={currency() === ccy}
                  aria-pressed={currency() === ccy}
                  onClick={() => setCurrency(ccy)}
                >
                  {ccy.toUpperCase()}
                </button>
              )}
            </For>
          </div>
        </div>
        <div class="quick">
          <For each={QUICK_AMOUNTS}>
            {(value) => (
              <button type="button" class="quick-btn" onClick={() => setAmountText(String(value))}>
                {formatNumber(value, 0)}
              </button>
            )}
          </For>
        </div>
      </div>

      <section class="headline" data-side={side()} aria-live="polite">
        <span class="headline-label">{side() === "buy" ? "需支付" : "可取得"}（TWD）</span>
        <strong class="headline-value">
          <Show when={selected().book} fallback={selected().error ? "—" : "…"}>
            {formatNumber(quote()?.twd ?? 0, 2)}
          </Show>
        </strong>
        <span class="headline-note">
          <Show when={selected().book} fallback={selected().error ? "無法取得行情" : "載入報價中…"}>
            <Show when={amount() > 0} fallback="請輸入數量">
              <Show when={quote()?.avgPrice} fallback="目前掛單簿沒有可用深度">
                {/* 要回傳 JSX 才會隨 avg() 更新；模板字串只會在首次渲染求值一次 */}
                {(avg) => (
                  <>
                    成交均價 ≈ {formatNumber(avg(), 4)} TWD / {ccyLabel()}
                  </>
                )}
              </Show>
            </Show>
          </Show>
        </span>
      </section>

      <Show when={(quote()?.unfilled ?? 0) > 0}>
        <p class="note warning">
          掛單簿深度不足，尚有 {formatNumber(quote()?.unfilled, 4)} {ccyLabel()} 無法成交
        </p>
      </Show>

      <Show when={selected().error}>
        {(message) => (
          <p class="note danger" role="status">
            {exchange()}：{message()}
          </p>
        )}
      </Show>

      <button
        type="button"
        class="detail-toggle"
        aria-expanded={detailOpen()}
        onClick={() => setDetailOpen(!detailOpen())}
      >
        吃單明細
        <span class="chevron" aria-hidden="true" />
      </button>

      <Show when={detailOpen()}>
        <section class="block">
          <h2 class="block-title">最佳買賣價 · {ccyLabel()}/TWD</h2>
          <div class="rows">
            <For each={EXCHANGES}>
              {(name) => {
                const prices = () => {
                  const book = books[name].book;
                  return book ? bestPrices(book) : { bid: null, ask: null };
                };
                return (
                  <div class="row quote-row" data-offline={books[name].error !== null}>
                    <span class="row-name">{name}</span>
                    <span class="bid">買盤 {formatNumber(prices().bid, 3)}</span>
                    <span class="ask">賣盤 {formatNumber(prices().ask, 3)}</span>
                  </div>
                );
              }}
            </For>
          </div>

          <h2 class="block-title">逐檔吃單</h2>
          <div class="rows">
            <For each={quote()?.fills ?? []} fallback={<div class="row row-empty">無吃單明細</div>}>
              {(fill) => (
                <div class="row">
                  <span>
                    {formatNumber(fill.volume, 4)} {ccyLabel()}
                  </span>
                  <span class="row-muted">@ {formatNumber(fill.price, 4)}</span>
                </div>
              )}
            </For>
          </div>
        </section>
      </Show>

      <footer class="status">
        <span>{statusText()}</span>
        <div class="status-actions">
          <select
            class="btn"
            aria-label="自動更新頻率"
            value={String(refreshSeconds())}
            onChange={(e) => onRefreshChange(Number(e.currentTarget.value))}
          >
            <For each={REFRESH_OPTIONS}>
              {(option) => <option value={String(option.seconds)}>{option.label}</option>}
            </For>
          </select>
          <button type="button" class="btn" disabled={fetching()} onClick={() => void refresh()}>
            更新
          </button>
        </div>
      </footer>
    </main>
  );
}
