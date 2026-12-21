import { render } from "solid-js/web";
import { App } from "./App.js";
import { initThemeAndEmbed } from "./lib/embed.js";
import "./styles.css";

// 先定好主題與嵌入模式再渲染，避免閃一下另一個主題
initThemeAndEmbed();

const root = document.getElementById("root");
if (!root) throw new Error("找不到 #root 掛載點");
render(() => <App />, root);
