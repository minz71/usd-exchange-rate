import { describe, expect, it } from "vitest";
import { isAllowedParent, parseTheme, themeFromMessage } from "./embed.js";

describe("parseTheme", () => {
  it("只接受 light / dark", () => {
    expect(parseTheme("light")).toBe("light");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("Dark")).toBeNull();
    expect(parseTheme(null)).toBeNull();
    expect(parseTheme(1)).toBeNull();
  });
});

describe("isAllowedParent", () => {
  const self = "https://usd-exchange-ten.vercel.app";
  it("允許部落格、本機部落格與同源", () => {
    expect(isAllowedParent("https://blog.minz.li", self)).toBe(true);
    expect(isAllowedParent("http://localhost:4321", self)).toBe(true);
    expect(isAllowedParent(self, self)).toBe(true);
  });
  it("拒絕其他來源與相似網域", () => {
    expect(isAllowedParent("https://evil.example", self)).toBe(false);
    expect(isAllowedParent("https://blog.minz.li.evil.example", self)).toBe(false);
    expect(isAllowedParent("http://blog.minz.li", self)).toBe(false);
    expect(isAllowedParent("null", self)).toBe(false);
  });
});

describe("themeFromMessage", () => {
  it("取出格式正確的主題訊息", () => {
    expect(themeFromMessage({ type: "usd-exchange-rate:theme", theme: "dark" })).toBe("dark");
  });
  it("忽略其他訊息", () => {
    expect(themeFromMessage({ type: "other:theme", theme: "dark" })).toBeNull();
    expect(themeFromMessage({ type: "usd-exchange-rate:theme", theme: "blue" })).toBeNull();
    expect(themeFromMessage("usd-exchange-rate:theme")).toBeNull();
    expect(themeFromMessage(null)).toBeNull();
  });
});
