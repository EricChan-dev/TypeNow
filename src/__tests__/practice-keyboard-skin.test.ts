import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, it, expect } from "vitest"
import {
  DEFAULT_PKB_SKIN,
  PKB_SKIN_LIST,
  RETIRED_PKB_SKINS,
  isPkbSkin,
  normalizePkbSkin,
  pkbSkinMeta,
} from "@/lib/practice-keyboard-skin"

/**
 * 键盘皮肤偏好。
 *
 * 这组用例守两条产品约束：
 *   1. **默认是「分区·海军蓝」**（2026-11-19 用户要求改回；沿革：磨砂玻璃 →
 *      分区·海军蓝 → 分区·奶油 2026-11-07 → 分区·海军蓝）。
 *      改默认值等于让所有没选过皮肤的用户下次进练习页看到另一块键盘，所以必须被测试锁住。
 *   2. **下架的皮肤不许漏到 CSS**。三轮下架的 id（第一版哨兵、两批实验、
 *      2026-11-23 的霓虹/奶油/暗夜）都从清单里删掉了，但老用户的 localStorage
 *      里还留着这些值 —— 直接交给 `data-skin` 会匹配不到任何规则，用户看到的
 *      是一块裸键盘。
 */
describe("键盘皮肤默认值", () => {
  it("默认是 zones（分区·海军蓝）", () => {
    expect(DEFAULT_PKB_SKIN).toBe("zones")
  })

  it("默认皮肤在清单里，且浅色可读的几套仍然可选", () => {
    // 海军蓝是 `tone: "dark"` 的键帽配色：练习页本身默认暗色主题，深色键盘
    // 与页面同调。这条断言不再要求默认必须 `auto/light` —— 2026-11-19 用户
    // 明确要海军蓝当默认，但不喜欢深色的用户仍能一键换到跟随主题的磨砂玻璃，
    // 所以这里锁的是「选择余地还在」，不是「默认必须浅」。
    const meta = pkbSkinMeta(DEFAULT_PKB_SKIN)
    expect(meta).toBeTruthy()
    expect(meta?.label).toBe("分区·海军蓝")
    expect(PKB_SKIN_LIST.some((s) => s.tone === "auto")).toBe(true)
    expect(PKB_SKIN_LIST.some((s) => s.tone === "light")).toBe(true)
  })

  it("默认皮肤排在选项第一位", () => {
    expect(PKB_SKIN_LIST[0].id).toBe(DEFAULT_PKB_SKIN)
  })

  it("用户挑出来的馒头与糖果都在清单里", () => {
    expect(PKB_SKIN_LIST.some((s) => s.id === "mantou")).toBe(true)
    expect(PKB_SKIN_LIST.some((s) => s.id === "candy")).toBe(true)
  })

  it("2026-12-01 比稿的暗夜机械与奶油复古都在清单里（tone 固定）", () => {
    const mecha = PKB_SKIN_LIST.find((s) => s.id === "mecha")
    const cream = PKB_SKIN_LIST.find((s) => s.id === "cream")
    expect(mecha?.label).toBe("暗夜机械")
    expect(mecha?.tone).toBe("dark")
    expect(cream?.label).toBe("奶油复古")
    expect(cream?.tone).toBe("light")
  })

  it("两批被下掉的皮肤都不再出现在清单里", () => {
    // 第一批：原键盘 + 首轮实验
    for (const retired of ["classic", "neon", "keycap", "paper", "line"]) {
      expect(PKB_SKIN_LIST.some((s) => s.id === (retired as string))).toBe(false)
    }
    // 第二批：2026-11 第二轮实验里没被留下的那几套
    for (const retired of ["rainbow", "jelly", "holo", "macaron", "sakura"]) {
      expect(PKB_SKIN_LIST.some((s) => s.id === (retired as string))).toBe(false)
    }
  })

  it("清单顺序固定（默认在最前，其后是磨砂、键膜、造型款，最后两套 2026-12-01 比稿）", () => {
    expect(PKB_SKIN_LIST.map((s) => s.id)).toEqual([
      "zones",
      "frost",
      "keymap",
      "keymap-cream",
      "mantou",
      "candy",
      "mecha",
      "cream",
    ])
  })

  it("每套在册皮肤都有对应的 CSS SKIN 段", () => {
    // 绊线：注册进 PKB_SKIN_LIST 的 id 必须在 practice-keyboard.css 里有
    // `.pk-root[data-skin="<id>"]` 段，否则设置里能选中却落 BASE 兜底脸。
    // retired 皮肤不在清单里（normalize 已迁移到默认），不需要段。
    //
    // 断言必须是「真实规则开口 + 规则体含 --pk- 变量」：只 toContain 选择器
    // 字面量有两种假通过 —— 皮肤段被掏成空规则时字面量仍在；注释/文档字符串
    // 里恰好出现带引号的完整选择器时误配。regex 要求 `{` 之后（[^}]* 可安全
    // 跨越换行，皮肤块是扁平变量声明）出现 `--pk-`，规则体为空或只有注释都会失败。
    const cssPath = fileURLToPath(new URL("../app/home/learn/practice-keyboard.css", import.meta.url))
    const css = readFileSync(cssPath, "utf8")
    for (const skin of PKB_SKIN_LIST) {
      const rulePattern = new RegExp(
        String.raw`\.pk-root\[data-skin="${skin.id}"\]\s*\{[^}]*--pk-`,
      )
      expect(css).toMatch(rulePattern)
    }
  })

  it("选项 id 唯一", () => {
    const ids = PKB_SKIN_LIST.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("每个选项都有非空的中文名与说明（设置项与预览页共用）", () => {
    for (const skin of PKB_SKIN_LIST) {
      expect(skin.label.trim().length).toBeGreaterThan(0)
      expect(skin.hint.trim().length).toBeGreaterThan(0)
    }
  })
})

describe("normalizePkbSkin", () => {
  it("合法值原样返回", () => {
    for (const skin of PKB_SKIN_LIST) {
      expect(normalizePkbSkin(skin.id)).toBe(skin.id)
    }
  })

  it("未设置（null）回落到默认值", () => {
    expect(normalizePkbSkin(null)).toBe(DEFAULT_PKB_SKIN)
    expect(normalizePkbSkin(undefined)).toBe(DEFAULT_PKB_SKIN)
  })

  it("已下架的皮肤迁移到默认值（老用户不会看到裸键盘）", () => {
    for (const retired of Object.keys(RETIRED_PKB_SKINS)) {
      expect(normalizePkbSkin(retired)).toBe(DEFAULT_PKB_SKIN)
      expect(isPkbSkin(retired)).toBe(false)
    }
    // 三轮下架的 id 都在迁移表里，漏一个就是一块裸键盘
    for (const retired of [
      "classic", "neon", "keycap", "paper", "line",
      "rainbow", "jelly", "holo", "macaron", "sakura",
      "zones-soft", "zones-glow", "keymap-night",
    ]) {
      expect(RETIRED_PKB_SKINS[retired]).toBe(DEFAULT_PKB_SKIN)
    }
  })

  it("脏数据回落到默认值", () => {
    expect(normalizePkbSkin("")).toBe(DEFAULT_PKB_SKIN)
    expect(normalizePkbSkin("removed-skin")).toBe(DEFAULT_PKB_SKIN)
    expect(normalizePkbSkin("ZONES")).toBe(DEFAULT_PKB_SKIN)
    expect(normalizePkbSkin(" zones ")).toBe(DEFAULT_PKB_SKIN)
  })

  it("isPkbSkin 与 normalize 口径一致", () => {
    expect(isPkbSkin("mantou")).toBe(true)
    expect(isPkbSkin("nope")).toBe(false)
    expect(isPkbSkin(null)).toBe(false)
    expect(isPkbSkin(42)).toBe(false)
  })
})

describe("pkbSkinMeta", () => {
  it("能取到对应元信息", () => {
    expect(pkbSkinMeta("mantou").label).toBe("馒头键盘")
    expect(pkbSkinMeta("frost").id).toBe("frost")
  })
})
