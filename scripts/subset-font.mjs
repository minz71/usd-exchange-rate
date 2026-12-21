#!/usr/bin/env node
/**
 * 產生介面用的圓體子集字型（與部落格相同的 jf-openhuninn，SIL OFL 1.1）
 *
 * 部落格用 vite-plugin-font 在建置期切字，但它依賴 cn-font-split 原生庫，在雲端建置上出過問題。
 * 這個工具的介面文字很少，所以改成在本機切一次、把幾十 KB 的 woff2 直接提交：
 * 從原始碼的字串常數與 JSX 文字抽出用到的字，加上 ASCII 與幾個符號，交給 subset-font（WASM，無原生依賴）。
 * 子集屬於 OFL 定義的修改版，不得沿用保留名稱 "open huninn"，所以切完會把字型內部名稱改成 Rounded Subset
 *（見 font-rename.mjs），CSS 的 font-family 也用這個名稱。
 *
 * 用法：
 *   node scripts/subset-font.mjs <jf-openhuninn-2.1.ttf 路徑>   # 重新產生字型與字表
 *   node scripts/subset-font.mjs --check                        # 只檢查字表是否涵蓋目前介面用到的字（不需字型檔）
 *
 * 改了介面文字後若 --check 失敗，就用原始字型檔重新產生一次。
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { readNames, renameFont } from "./font-rename.mjs";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT_FONT = join(root, "public", "fonts", "rounded-subset.woff2");
const OUT_CHARS = join(root, "public", "fonts", "rounded-subset.chars.txt");
/** 子集字型對外的名稱；不能含原字型的保留名稱 */
const FONT_NAMES = {
  family: "Rounded Subset",
  postScript: "RoundedSubset-Regular",
  uniqueId: "RoundedSubset-Regular;usd-exchange-rate",
};

/** ASCII 可見字元與介面會用到的全形標點、符號 */
const BASE_CHARS =
  Array.from({ length: 0x7e - 0x20 + 1 }, (_, i) => String.fromCharCode(0x20 + i)).join("") +
  "≈—·…⇄：（）、，。！？「」％";

function listSourceFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listSourceFiles(full));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) files.push(full);
  }
  return files;
}

/** 只收字串常數、樣板字串片段與 JSX 文字，註解裡的中文不會被切進字型 */
function collectFromSource(file) {
  const text = readFileSync(file, "utf8");
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const parts = [];
  const visit = (node) => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      parts.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return parts.join("");
}

function neededChars() {
  const files = listSourceFiles(join(root, "src"));
  let text = BASE_CHARS + readFileSync(join(root, "index.html"), "utf8");
  for (const file of files) text += collectFromSource(file);
  // 去掉換行、tab 等控制字元後去重排序
  const chars = new Set(Array.from(text).filter((ch) => ch >= " "));
  return { chars: [...chars].sort(), files: files.map((f) => relative(root, f)) };
}

const args = process.argv.slice(2);
const { chars } = neededChars();

if (args[0] === "--check") {
  let committed;
  try {
    committed = new Set(Array.from(readFileSync(OUT_CHARS, "utf8")));
  } catch {
    console.error(`✗ 找不到 ${relative(root, OUT_CHARS)}，請先產生字型`);
    process.exit(1);
  }
  const missing = chars.filter((ch) => !committed.has(ch));
  if (missing.length > 0) {
    console.error(`✗ 子集字型缺少 ${missing.length} 個字：${missing.join("")}`);
    console.error("  請執行：node scripts/subset-font.mjs <jf-openhuninn-2.1.ttf 路徑>");
    process.exit(1);
  }
  console.log(`✓ 子集字型涵蓋介面用到的 ${chars.length} 個字`);
  process.exit(0);
}

const sourcePath = args[0];
if (!sourcePath) {
  console.error("用法：node scripts/subset-font.mjs <jf-openhuninn-2.1.ttf 路徑> | --check");
  process.exit(1);
}

const { default: subsetFont } = await import("subset-font");
const { default: fontverter } = await import("fontverter");
const sfnt = await subsetFont(readFileSync(sourcePath), chars.join(""), { targetFormat: "sfnt" });
const renamed = renameFont(Buffer.from(sfnt), FONT_NAMES);
const leaked = readNames(renamed).filter(
  ({ nameId, text }) => [1, 3, 4, 6, 16].includes(nameId) && /huninn|粉圓/i.test(text),
);
if (leaked.length > 0) {
  console.error("✗ 改名後仍含原字型名稱：", leaked);
  process.exit(1);
}
const subset = await fontverter.convert(renamed, "woff2");
mkdirSync(dirname(OUT_FONT), { recursive: true });
writeFileSync(OUT_FONT, subset);
writeFileSync(OUT_CHARS, chars.join(""));
console.log(
  `✓ ${relative(root, OUT_FONT)}：${chars.length} 個字，${(subset.length / 1024).toFixed(1)} KB，字型名稱 ${FONT_NAMES.family}`,
);
