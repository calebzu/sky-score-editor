import { describe, it, expect } from "vitest";
import { interpolate, translate, DICTS, type Locale, type MsgKey } from "../i18n";

describe("interpolate", () => {
  it("returns template unchanged when no params", () => {
    expect(interpolate("hello {name}")).toBe("hello {name}");
  });

  it("replaces placeholders with params", () => {
    expect(interpolate("已填 key {key} 到 bar {bar}", { key: 5, bar: 2 })).toBe(
      "已填 key 5 到 bar 2",
    );
  });

  it("keeps unknown placeholders intact when a param is missing", () => {
    expect(interpolate("{a} {b}", { a: 1 })).toBe("1 {b}");
  });

  it("stringifies number params including 0", () => {
    expect(interpolate("{n}", { n: 0 })).toBe("0");
  });

  it("replaces a repeated placeholder everywhere", () => {
    expect(interpolate("{x}-{x}", { x: "z" })).toBe("z-z");
  });

  it("leaves text without placeholders untouched even with params", () => {
    expect(interpolate("plain text", { foo: 1 })).toBe("plain text");
  });
});

describe("translate", () => {
  it("returns Chinese for zh and English for en on the same key", () => {
    expect(translate("zh", "edBack")).toBe("← 返回");
    expect(translate("en", "edBack")).toBe("← Back");
  });

  it("interpolates inside a real dictionary entry", () => {
    expect(translate("zh", "edBarsSuffix", { n: 7 })).toBe(" · 7 小节");
    expect(translate("en", "edBarsSuffix", { n: 7 })).toBe(" · 7 bars");
  });

  it("fills multi-param status strings", () => {
    expect(translate("en", "edFilled", { key: 8, bar: 2, beat: 3, voice: "melody" })).toBe(
      "Filled key 8 into bar 2 beat 3 melody",
    );
  });
});

describe("dictionary completeness (zh / en parity)", () => {
  const zhKeys = Object.keys(DICTS.zh).sort();
  const enKeys = Object.keys(DICTS.en).sort();

  it("zh and en have identical key sets", () => {
    expect(enKeys).toEqual(zhKeys);
  });

  it("has no empty values in either locale", () => {
    for (const loc of ["zh", "en"] as Locale[]) {
      for (const [k, v] of Object.entries(DICTS[loc])) {
        expect(v.length, `${loc}.${k} should be non-empty`).toBeGreaterThan(0);
      }
    }
  });

  it("has matching {placeholders} for each key across zh / en", () => {
    const placeholders = (s: string) => (s.match(/\{(\w+)\}/g) ?? []).slice().sort();
    for (const k of zhKeys as MsgKey[]) {
      expect(placeholders(DICTS.en[k]), `placeholder mismatch for "${k}"`).toEqual(
        placeholders(DICTS.zh[k]),
      );
    }
  });
});
