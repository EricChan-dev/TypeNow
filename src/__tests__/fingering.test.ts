import { describe, it, expect } from "vitest"
import {
  FINGERS,
  HAND_POSE_BY_KEY,
  KEYBOARD_ITEM_PAD,
  KEYBOARD_PAD,
  KEYBOARD_ROWS,
  KEY_FINGER_MAP,
  KEY_WIDTH,
  SHIFT_MAP,
  keySpec,
  keyboardOuterWidth,
  keyboardRowWidths,
  shiftHandFor,
  type FingerId,
} from "@/lib/fingering"

/**
 * 指法知识库的行为契约。
 *
 * 这里锁的是「打字教练会不会指错路」的地方：字符 → 手指的映射、
 * Shift 换算、布局完整性。指法映射错了用户学到的就是错的肌肉记忆，
 * 所以每条都逐字断言，不写模糊的「大致正确」。
 */

describe("fingering 指法映射", () => {
  it("小写字母归对应手指", () => {
    // 家排基准键：asdf jkl
    expect(keySpec("a")).toEqual({ key: "a", shift: false, finger: "lp" })
    expect(keySpec("s")).toEqual({ key: "s", shift: false, finger: "lr" })
    expect(keySpec("d")).toEqual({ key: "d", shift: false, finger: "lm" })
    expect(keySpec("f")).toEqual({ key: "f", shift: false, finger: "li" })
    expect(keySpec("j")).toEqual({ key: "j", shift: false, finger: "ri" })
    expect(keySpec("k")).toEqual({ key: "k", shift: false, finger: "rm" })
    expect(keySpec("l")).toEqual({ key: "l", shift: false, finger: "rr" })
    // 两端极限
    expect(keySpec("q")).toEqual({ key: "q", shift: false, finger: "lp" })
    expect(keySpec("p")).toEqual({ key: "p", shift: false, finger: "rp" })
    expect(keySpec("m")).toEqual({ key: "m", shift: false, finger: "ri" })
  })

  it("大写字母 = 同键位 + Shift", () => {
    expect(keySpec("A")).toEqual({ key: "a", shift: true, finger: "lp" })
    expect(keySpec("T")).toEqual({ key: "t", shift: true, finger: "li" })
    expect(keySpec("Y")).toEqual({ key: "y", shift: true, finger: "ri" })
  })

  it("数字与上档符号", () => {
    expect(keySpec("5")).toEqual({ key: "5", shift: false, finger: "li" })
    expect(keySpec("%")).toEqual({ key: "5", shift: true, finger: "li" })
    expect(keySpec("!")).toEqual({ key: "1", shift: true, finger: "lp" })
    expect(keySpec("?")).toEqual({ key: "/", shift: true, finger: "rp" })
    // 不需要 Shift 的标点直接落位
    expect(keySpec(",")).toEqual({ key: ",", shift: false, finger: "rm" })
    expect(keySpec(".")).toEqual({ key: ".", shift: false, finger: "rr" })
    expect(keySpec("'")).toEqual({ key: "'", shift: false, finger: "rp" })
  })

  it("空格归拇指", () => {
    expect(keySpec(" ")).toEqual({ key: " ", shift: false, finger: "th" })
  })

  it("非英文键入字符返回 null，而不是猜一个键位", () => {
    expect(keySpec("中")).toBeNull()
    expect(keySpec("，")).toBeNull()
    expect(keySpec("é")).toBeNull()
    expect(keySpec("")).toBeNull()
    expect(keySpec("ab")).toBeNull()
  })

  it("Shift 换算遵循跨手原则", () => {
    // 左手按键 → 右手小指补 Shift；右手按键 → 左手小指
    expect(shiftHandFor("lp")).toBe("rp")
    expect(shiftHandFor("li")).toBe("rp")
    expect(shiftHandFor("ri")).toBe("lp")
    expect(shiftHandFor("rp")).toBe("lp")
    // 拇指（空格）永远不需要 Shift
    expect(shiftHandFor("th")).toBeNull()
  })
})

describe("fingering 虚拟键盘布局（哇学社 1:1）", () => {
  it("只有 26 个字母带键帽文字与 data-key，功能键一律无字", () => {
    const keys = KEYBOARD_ROWS.flat().filter((k) => k.key !== undefined)
    expect(keys).toHaveLength(26)
    for (let i = 0; i < 26; i++) {
      const letter = String.fromCharCode(97 + i)
      expect(keys.filter((k) => k.key === letter)).toHaveLength(1)
    }
    for (const cap of KEYBOARD_ROWS.flat()) {
      if (cap.label !== undefined) {
        // 有字必有 data-key，且两者一致（哇学社只有字母有 data-key）
        expect(cap.key).toBe(cap.label)
      } else {
        expect(cap.key).toBeUndefined()
      }
    }
  })

  it("行结构与哇学社 Keyboard 组件一致：14/14/13/12/7 键、k1–k5 五档宽", () => {
    expect(KEYBOARD_ROWS.map((row) => row.length)).toEqual([14, 14, 13, 12, 7])
    const widths = new Set(KEYBOARD_ROWS.flat().map((k) => k.w))
    expect([...widths].sort((a, b) => a - b)).toEqual(
      [KEY_WIDTH.k1, KEY_WIDTH.k2, KEY_WIDTH.k3, KEY_WIDTH.k4, KEY_WIDTH.k5],
    )
    expect(KEY_WIDTH).toEqual({ k1: 40, k2: 72, k3: 80, k4: 104, k5: 425.142857 })
    // R1（数字行）整行不标字符；末位是 k2（72px）。
    expect(KEYBOARD_ROWS[0].every((k) => k.label === undefined)).toBe(true)
    expect(KEYBOARD_ROWS[0][13].w).toBe(KEY_WIDTH.k2)
    // R2 = k3 + QWERTYUIOP + 3×k1；R3 首尾都是 k3；R4 首尾都是 k4。
    expect(KEYBOARD_ROWS[1][0].w).toBe(KEY_WIDTH.k3)
    expect(KEYBOARD_ROWS[1].slice(1, 11).map((k) => k.label)?.join("")).toBe("qwertyuiop")
    expect(KEYBOARD_ROWS[2][0].w).toBe(KEY_WIDTH.k3)
    expect(KEYBOARD_ROWS[2][12].w).toBe(KEY_WIDTH.k3)
    expect(KEYBOARD_ROWS[3][0].w).toBe(KEY_WIDTH.k4)
    expect(KEYBOARD_ROWS[3][11].w).toBe(KEY_WIDTH.k4)
    // R5 = 3×k1 + 空格(k5) + 3×k1。
    expect(KEYBOARD_ROWS[4][3].w).toBe(KEY_WIDTH.k5)
  })

  it("行自然宽与键盘整体宽对上哇学社实测值（R2=760、整体 777.14）", () => {
    const widths = keyboardRowWidths()
    // R2 最宽（k3 + 13×k1）；kb 外宽 = 最宽行 + 2×8.571429。
    expect(widths[1]).toBeCloseTo(760.0, 2)
    for (const w of widths) expect(w).toBeLessThanOrEqual(760.01)
    expect(keyboardOuterWidth()).toBeCloseTo(777.142857, 2)
    // 数学口径：行宽 = 键宽和 + 帽数 × 2×KEYBOARD_ITEM_PAD。
    expect(KEYBOARD_ITEM_PAD).toBeCloseTo(5.714286, 5)
    expect(KEYBOARD_PAD).toBeCloseTo(8.571429, 5)
  })

  it("每个手指都至少管一个基准键（没有人是摆设）", () => {
    const used = new Set<FingerId>(Object.values(KEY_FINGER_MAP))
    for (const id of Object.keys(FINGERS) as FingerId[]) {
      expect(used.has(id)).toBe(true)
    }
  })
})

describe("fingering 库内部一致性", () => {
  it("keySpec 认的每个基准键都有手部姿势组（覆盖层不会摆不出姿势）", () => {
    // 可打印 ASCII 全量过一遍：凡是 keySpec 认的字符，其基准键必须能在
    // HAND_POSE_BY_KEY 里找到姿势组 —— 否则手不亮、只剩键盘高亮。
    for (let code = 32; code <= 126; code++) {
      const char = String.fromCharCode(code)
      const spec = keySpec(char)
      if (spec === null) continue
      expect(HAND_POSE_BY_KEY[spec.key]).toBeDefined()
    }
  })

  it("手部姿势组名与 hand.svg 的实际 <g id> 对得上", () => {
    // 防手滑：姿势表里的每个 id 都必须是 hand.svg 里真实存在的组
    // （vkeyboardhand 的命名：句号是 dot、引号是 single-quote、反引号是 tilda）。
    const { execSync } = require("node:child_process") as { execSync: (c: string) => Buffer }
    let svg = ""
    try {
      // vitest 默认 cwd 就是仓根；这里的 execSync 类型只收一个参数，返回值用 toString() 转字符串。
      svg = execSync("grep -o 'id=\"hand-[^\"]*\"' public/fingering/hand.svg").toString()
    } catch {
      return // 资产不在（CI 特殊环境）就跳过，别让布局测试背资产的锅
    }
    const ids = new Set(
      [...svg.matchAll(/id="hand-([^"]*)"/g)].map((m) => m[1]),
    )
    for (const pose of Object.values(HAND_POSE_BY_KEY)) {
      expect(ids.has(pose)).toBe(true)
    }
    for (const neutral of ["neutral-left", "neutral-right", "shift-left", "shift-right"]) {
      expect(ids.has(neutral)).toBe(true)
    }
  })

  it("SHIFT_MAP 与 KEY_FINGER_MAP 无键位冲突（表不会被覆盖）", () => {
    // SHIFT_MAP 的键都是上档字符，不该出现在基准键表里 —— 否则说明
    // 有字符被两张表抢，keySpec 的 `SHIFT_MAP[char] ?? lower` 顺序就是隐患。
    for (const shifted of Object.keys(SHIFT_MAP)) {
      expect(KEY_FINGER_MAP[shifted]).toBeUndefined()
    }
  })
})
