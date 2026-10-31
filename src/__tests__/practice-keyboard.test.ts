import { describe, it, expect } from "vitest"
import {
  PKB_FINGER_SHORT,
  PKB_ROWS,
  PKB_ZONE_FINGERS,
  pkbActiveKeys,
  pkbFingerForKey,
  pkbKeyState,
  type PkbKeyId,
} from "@/lib/practice-keyboard"
import { FINGERS, KEY_FINGER_MAP, KEYBOARD_ROWS, keyboardOuterWidth } from "@/lib/fingering"

/**
 * 新版练习页键盘的纯逻辑。
 *
 * 这组用例要锁住三件事，全都来自「复制一套但行为不许漂」这条约束：
 *   1. **几何与现有键盘完全一致** —— 键帽宽度是本文件的真值来源（手部 SVG
 *      按键盘实测宽度定位），复制时歪一行，手图就会飘出键帽之外；
 *   2. **高亮换算与现有实现同源** —— 都用 `lib/fingering.keySpec`，不许出现
 *      第二套「这一键该用哪根手指」的判断；
 *   3. **新增的 Shift / 标点高亮**（现有键盘没有）有确定语义。
 */
describe("PKB_ROWS 几何", () => {
  it("行数、每行键帽数与现有键盘逐行一致", () => {
    expect(PKB_ROWS).toHaveLength(KEYBOARD_ROWS.length)
    PKB_ROWS.forEach((row, i) => {
      expect(row).toHaveLength(KEYBOARD_ROWS[i].length)
    })
  })

  it("每顶键帽宽度等于现有键盘同位置的宽度（手图定位依赖这个不变量）", () => {
    PKB_ROWS.forEach((row, r) => {
      row.forEach((cap, c) => {
        expect(cap.w).toBe(KEYBOARD_ROWS[r][c].w)
      })
    })
  })

  it("键帽 id 全局唯一（React key 与 data-key 都靠它）", () => {
    const ids = PKB_ROWS.flat().map((cap) => cap.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("26 个字母都在可高亮集合里，且带字帽", () => {
    const letters = PKB_ROWS.flat().filter((cap) => /^[a-z]$/.test(cap.id))
    expect(letters).toHaveLength(26)
    for (const cap of letters) {
      expect(cap.hittable).toBe(true)
      expect(cap.label).toBe(cap.id.toUpperCase())
    }
  })

  it("标点 / 数字 / 空格也可高亮 —— 这是相对现有键盘的增强", () => {
    const hittable = new Set(PKB_ROWS.flat().filter((cap) => cap.hittable).map((cap) => cap.id))
    for (const id of [",", ".", ";", "'", "/", "[", "]", "\\", "-", "=", "0", "9", "space"] as PkbKeyId[]) {
      expect(hittable.has(id)).toBe(true)
    }
  })

  it("功能键（Tab/Caps/Enter/Ctrl 那批）不参与高亮", () => {
    const hittable = new Set(PKB_ROWS.flat().filter((cap) => cap.hittable).map((cap) => cap.id))
    for (const id of ["tab", "caps", "enter", "backspace", "ctrl-left", "meta-left", "alt-left"] as PkbKeyId[]) {
      expect(hittable.has(id)).toBe(false)
    }
  })

  it("可高亮的键必须在指法真值表里查得到（两处真值不许分叉）", () => {
    // 空格在 KEY_FINGER_MAP 里记作 " "，布局里叫 "space"；两个 Shift 是新增的
    // 提示键，本身不参与「该用哪根手指」的换算。
    const skip = new Set<string>(["space", "shift-left", "shift-right"])
    for (const cap of PKB_ROWS.flat()) {
      if (!cap.hittable || skip.has(cap.id)) continue
      expect(KEY_FINGER_MAP[cap.id]).toBeDefined()
    }
  })

  it("整键宽度仍是现有键盘的 777.14（缩放负边距等常量按它推的）", () => {
    // 直接比较两边的可高亮/不可高亮总量，等于比较整块键盘宽度。
    const widthOf = (rows: { w: number }[][]) =>
      rows.map((row) => row.reduce((sum, cap) => sum + cap.w, 0))
    expect(widthOf(PKB_ROWS)).toEqual(widthOf(KEYBOARD_ROWS))
    // 实测值 777.14…（哇学社 index-CQ_9k09F.css 的 48.57143rem × 16）。
    // 只断到 1 位小数：这里要守的是「两套键盘同宽」，不是浮点尾数的第 5 位。
    expect(keyboardOuterWidth()).toBeCloseTo(777.14, 1)
  })
})

describe("pkbActiveKeys", () => {
  it("小写字母：亮字母键，不需要 Shift", () => {
    expect(pkbActiveKeys("a")).toEqual({ key: "a", shift: null, finger: "lp" })
    expect(pkbActiveKeys("m")).toEqual({ key: "m", shift: null, finger: "ri" })
  })

  it("大写字母：亮字母键 + **另一只手**的 Shift（跨手原则）", () => {
    // a 归左手小指 → 由右手补 Shift
    expect(pkbActiveKeys("A")).toEqual({ key: "a", shift: "right", finger: "lp" })
    // j 归右手食指 → 由左手补 Shift
    expect(pkbActiveKeys("J")).toEqual({ key: "j", shift: "left", finger: "ri" })
  })

  it("上档符号：还原到基准键 + 对应 Shift 侧", () => {
    // ? = Shift + /，/ 归右手小指 → 左手 Shift
    expect(pkbActiveKeys("?")).toEqual({ key: "/", shift: "left", finger: "rp" })
    // : = Shift + ;，; 归右手小指 → 左手 Shift
    expect(pkbActiveKeys(":")).toEqual({ key: ";", shift: "left", finger: "rp" })
    // _ = Shift + -。注意本仓的指法表把数字行右半段（0 - = p [ ] \ ; ' /）
    // 统一记在**右手小指**上（见 lib/fingering.KEY_FINGER_MAP），所以这里
    // 出的是左手 Shift —— 断言按表来，不按"标准指法"的想象来。
    expect(pkbActiveKeys("_")).toEqual({ key: "-", shift: "left", finger: "rp" })
  })

  it("空格只亮空格键，不问 Shift", () => {
    expect(pkbActiveKeys(" ")).toEqual({ key: "space", shift: null, finger: "th" })
  })

  it("中文 / emoji / 空值：什么都不亮（不是英文键入的一部分）", () => {
    expect(pkbActiveKeys("中")).toEqual({ key: null, shift: null, finger: null })
    expect(pkbActiveKeys("🐱")).toEqual({ key: null, shift: null, finger: null })
    expect(pkbActiveKeys("")).toEqual({ key: null, shift: null, finger: null })
    expect(pkbActiveKeys(null)).toEqual({ key: null, shift: null, finger: null })
  })
})

describe("pkbKeyState", () => {
  it("下一键对应的键帽是 active，其余不是", () => {
    expect(pkbKeyState({ id: "a", nextChar: "A" })).toEqual({ active: true, error: false })
    expect(pkbKeyState({ id: "shift-right", nextChar: "A" })).toEqual({ active: true, error: false })
    expect(pkbKeyState({ id: "shift-left", nextChar: "A" })).toEqual({ active: false, error: false })
    expect(pkbKeyState({ id: "b", nextChar: "A" })).toEqual({ active: false, error: false })
  })

  it("答错回传的正确起手键标红，且不影响「下一键」的蓝", () => {
    expect(pkbKeyState({ id: "t", nextChar: "h", errorKey: "t" })).toEqual({
      active: false,
      error: true,
    })
    // 同一个键既是下一键又刚打错：两个状态都成立，CSS 里红色优先。
    expect(pkbKeyState({ id: "t", nextChar: "t", errorKey: "t" })).toEqual({
      active: true,
      error: true,
    })
  })

  it("大写开头的错误字符也落在同一个基准键上", () => {
    expect(pkbKeyState({ id: "a", errorKey: "A" })).toEqual({ active: false, error: true })
  })

  it("空格答错：红落在空格键，而不是某个字母", () => {
    expect(pkbKeyState({ id: "space", errorKey: " " })).toEqual({ active: false, error: true })
    expect(pkbKeyState({ id: "a", errorKey: " " })).toEqual({ active: false, error: false })
  })

  it("没有提示时所有键都是干净态", () => {
    expect(pkbKeyState({ id: "q" })).toEqual({ active: false, error: false })
    expect(pkbKeyState({ id: "q", nextChar: null, errorKey: null })).toEqual({
      active: false,
      error: false,
    })
  })
})

/**
 * 「按手指分区上色」的皮肤（zones / zones-soft / zones-glow）唯一依据是
 * 键帽上的 `data-finger`。这组用例锁住：分区来自指法真值表、8 个区都在、
 * 功能键没有分区（否则 Shift 会被染成小指色，看起来像字母键）。
 */
describe("键帽 → 手指（分区上色依据）", () => {
  it("字母/数字/符号的手指与指法真值表一致", () => {
    for (const cap of PKB_ROWS.flat()) {
      if (cap.id === "space") {
        expect(cap.finger).toBe("th")
        continue
      }
      if (!cap.hittable) continue
      if (cap.id === "shift-left" || cap.id === "shift-right") continue
      expect(cap.finger).toBe(KEY_FINGER_MAP[cap.id])
    }
  })

  it("功能键没有分区（Tab / Caps / Enter / Ctrl / Backspace / Shift）", () => {
    const functional: PkbKeyId[] = [
      "tab", "caps", "enter", "backspace",
      "shift-left", "shift-right",
      "ctrl-left", "ctrl-right", "meta-left", "meta-right", "alt-left", "alt-right",
    ]
    for (const id of functional) {
      expect(pkbFingerForKey(id)).toBeUndefined()
    }
  })

  it("八个分区都至少有一个键，否则会有一个颜色永远不出现", () => {
    const used = new Set(PKB_ROWS.flat().map((cap) => cap.finger).filter(Boolean))
    for (const finger of PKB_ZONE_FINGERS) {
      expect(used.has(finger)).toBe(true)
    }
    // 分区集合 = 除拇指外的 8 根手指：拇指只按空格，分区皮肤里画成功能键
    expect(PKB_ZONE_FINGERS).toHaveLength(8)
    expect(PKB_ZONE_FINGERS).not.toContain("th")
    expect(PKB_ZONE_FINGERS.every((f) => FINGERS[f] !== undefined)).toBe(true)
  })

  it("空格归拇指", () => {
    expect(pkbFingerForKey("space")).toBe("th")
  })
})

/**
 * 键帽铭文（键膜皮肤：字母下面那行「小指 / 无名 / 中指 / 食指」）。
 *
 * 文案必须短到能放进 40px 键帽，并且**不含「左右」** —— 左右手是靠颜色区分的，
 * 字里再写一遍既放不下也冗余（见 lib/practice-keyboard 的注释）。
 */
describe("键帽铭文", () => {
  it("每个手指都有短名，最长三个字", () => {
    for (const [, short] of Object.entries(PKB_FINGER_SHORT)) {
      expect(short.length).toBeGreaterThan(0)
      expect(short.length).toBeLessThanOrEqual(3)
      expect(short).not.toMatch(/[左右]/)
    }
  })

  it("同一根手指在手两侧叫同一个名字（靠颜色分左右）", () => {
    expect(PKB_FINGER_SHORT.lp).toBe(PKB_FINGER_SHORT.rp)
    expect(PKB_FINGER_SHORT.lr).toBe(PKB_FINGER_SHORT.rr)
    expect(PKB_FINGER_SHORT.lm).toBe(PKB_FINGER_SHORT.rm)
    expect(PKB_FINGER_SHORT.li).toBe(PKB_FINGER_SHORT.ri)
    expect(PKB_FINGER_SHORT.th).toBe("大拇指")
  })
})
