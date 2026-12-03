import { existsSync, readFileSync } from "node:fs"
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
import { PKB_ROWS } from "@/lib/practice-keyboard"
import { PKB_IMAGE_LAYOUTS } from "@/lib/practice-keyboard-image-layout"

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
  it("默认是 classic（默认经典）", () => {
    expect(DEFAULT_PKB_SKIN).toBe("classic")
  })

  it("默认皮肤在清单里，且浅色与深色皮肤均可选", () => {
    const meta = pkbSkinMeta(DEFAULT_PKB_SKIN)
    expect(meta).toBeTruthy()
    expect(meta?.label).toBe("默认经典")
    expect(PKB_SKIN_LIST.some((s) => s.tone === "auto")).toBe(true)
    expect(PKB_SKIN_LIST.some((s) => s.tone === "dark")).toBe(true)
    expect(PKB_SKIN_LIST.some((s) => s.tone === "light")).toBe(true)
  })

  it("默认皮肤排在选项第一位", () => {
    expect(PKB_SKIN_LIST[0].id).toBe(DEFAULT_PKB_SKIN)
  })

  it("已下架的旧 CSS 皮肤不再出现在清单里", () => {
    for (const retired of ["frost", "neon", "keycap", "paper", "line"]) {
      expect(PKB_SKIN_LIST.some((s) => s.id === (retired as string))).toBe(false)
    }
    for (const retired of ["rainbow", "jelly", "holo", "macaron", "sakura"]) {
      expect(PKB_SKIN_LIST.some((s) => s.id === (retired as string))).toBe(false)
    }
    for (const retired of ["zones", "keymap", "keymap-cream", "mantou", "candy"]) {
      expect(PKB_SKIN_LIST.some((s) => s.id === (retired as string))).toBe(false)
    }
  })

  it("清单顺序固定（默认 classic 在最前，其后是 7 款图片皮肤）", () => {
    expect(PKB_SKIN_LIST.map((s) => s.id)).toEqual([
      "classic",
      "candy-ribbon",
      "cloud-rainbow",
      "honey-bear",
      "cute-cat",
      "sakura-jelly",
      "forest-wood",
      "cyber-mech",
    ])
  })

  it("声明了 image 的图片皮肤在 public 目录下均有对应静态文件", () => {
    const publicDir = fileURLToPath(new URL("../../public", import.meta.url))
    const imageSkins = PKB_SKIN_LIST.filter((s) => Boolean(s.image))
    expect(imageSkins).toHaveLength(7)
    for (const skin of imageSkins) {
      const filePath = `${publicDir}${skin.image}`
      expect(existsSync(filePath), `缺少键盘皮肤图片: ${filePath}`).toBe(true)
      const layout = PKB_IMAGE_LAYOUTS[skin.id]
      expect(layout, `缺少图片键盘键位校准表: ${skin.id}`).toBeDefined()
      expect(layout).toHaveLength(PKB_ROWS.length)
      for (let r = 0; r < PKB_ROWS.length; r++) {
        expect(layout[r].keys).toHaveLength(PKB_ROWS[r].length)
      }
    }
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
      "frost", "neon", "keycap", "paper", "line",
      "rainbow", "jelly", "holo", "macaron", "sakura",
      "zones", "zones-soft", "zones-glow", "keymap-night",
    ]) {
      expect(RETIRED_PKB_SKINS[retired]).toBe(DEFAULT_PKB_SKIN)
    }
  })

  it("第四轮下架（2026-12-01 比稿落选）：mecha 迁移到默认值 classic", () => {
    expect(normalizePkbSkin("mecha")).toBe("classic")
    expect(isPkbSkin("mecha")).toBe(false)
  })

  it("第四轮下架（2026-12-01 比稿落选）：cream 迁移到默认值 classic", () => {
    expect(normalizePkbSkin("cream")).toBe("classic")
    expect(isPkbSkin("cream")).toBe(false)
  })

  it("脏数据回落到默认值", () => {
    expect(normalizePkbSkin("")).toBe(DEFAULT_PKB_SKIN)
    expect(normalizePkbSkin("removed-skin")).toBe(DEFAULT_PKB_SKIN)
    expect(normalizePkbSkin("ZONES")).toBe(DEFAULT_PKB_SKIN)
    expect(normalizePkbSkin(" zones ")).toBe(DEFAULT_PKB_SKIN)
  })

  it("isPkbSkin 与 normalize 口径一致", () => {
    expect(isPkbSkin("candy-ribbon")).toBe(true)
    expect(isPkbSkin("nope")).toBe(false)
    expect(isPkbSkin(null)).toBe(false)
    expect(isPkbSkin(42)).toBe(false)
  })
})

describe("pkbSkinMeta", () => {
  it("能取到对应元信息", () => {
    expect(pkbSkinMeta("candy-ribbon").label).toBe("糖果蝴蝶结")
    expect(pkbSkinMeta("cyber-mech").id).toBe("cyber-mech")
  })
})
