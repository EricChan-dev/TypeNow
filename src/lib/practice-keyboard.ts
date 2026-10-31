/**
 * 新版练习页键盘（`PracticeKeyboard`）的布局与「下一键」换算。
 *
 * ── 为什么是「复制一套」而不是改造现有键盘 ──────────────────────────────────
 *
 * 用户要求（2026-11）：练习页上那块指法键盘保持不变，另外复制一套出来做几种
 * 新风格。原因是现有 `.fg-*` 那套同时被**独立指法练习**（`FingeringPractice`）
 * 和内嵌提示（`FingeringGuide`）复用，几何数值（777.14 / 键帽 40 / 手部 SVG
 * 定位公式）又是从哇学社 1:1 复刻出来的实测值 —— 在上面试新配色，等于让
 * 两种性质完全不同的东西互相牵制。
 *
 * 所以这里另起一套：
 *   · 键帽宽度**直接复用** `lib/fingering` 的 `KEY_WIDTH`，几何不会漂；
 *   · 行布局从 `KEYBOARD_ROWS`（现有真值）派生，只额外补上 `data-key` 标记 ——
 *     不复制一份宽度数组，否则两边迟早对不上；
 *   · 类名换成 `.pk-*`，CSS 落在 `app/home/learn/practice-keyboard.css`，
 *     与 `fingering-practice.css` 零共享、零覆盖；
 *   · 现有键盘的代码一个字都不动，用户不切风格时渲染路径完全不变。
 *
 * ── 相对现有键盘的两处增强（只在新键盘里生效）───────────────────────────────
 *
 *   1. **标点键也能高亮**。现有键盘只有 26 个字母带 `data-key`，句子里的
 *      `,` `.` `'` `?` 这些键亮不起来；这里按 QWERTY 的物理布局给数字行、
 *      标点键、空格都补上 id（宽度不变，仍是那批装饰帽）。
 *   2. **Shift 键跟着亮**。现有键盘只高亮基准键，大写字母 / 上档符号要按的
 *      Shift 从来不提示；这里用 `shiftHandFor()` 的跨手原则算出该按哪一侧，
 *      给左右 Shift 也打上标记（`shift-left` / `shift-right`）。
 *
 * 纯模块：不 import React、不碰 DOM、不读 localStorage —— 单测能直接跑。
 */

import {
  KEYBOARD_ROWS,
  KEY_FINGER_MAP,
  shiftHandFor,
  keySpec,
  type FingerId,
} from "@/lib/fingering"

/** 一行里每个键帽的语义 id（`data-key` 用，也用作 React key）。 */
export type PkbKeyId =
  | "`" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "0" | "-" | "="
  | "backspace"
  | "tab"
  | "q" | "w" | "e" | "r" | "t" | "y" | "u" | "i" | "o" | "p"
  | "[" | "]" | "\\"
  | "caps"
  | "a" | "s" | "d" | "f" | "g" | "h" | "j" | "k" | "l"
  | ";" | "'"
  | "enter"
  | "shift-left"
  | "z" | "x" | "c" | "v" | "b" | "n" | "m"
  | "," | "." | "/"
  | "shift-right"
  | "ctrl-left" | "meta-left" | "alt-left"
  | "space"
  | "alt-right" | "meta-right" | "ctrl-right"

/** 渲染一个键帽所需的全部信息。 */
export interface PkbKeyCap {
  /** 稳定 id（React key + `data-key`），同布局给 React 用，不参与指法换算。 */
  id: PkbKeyId
  /** 键帽宽度 px（来自现有键盘的实测值）。 */
  w: number
  /** 键帽上显示的字（只有字母与 Shift 有；其余是装饰帽，保持哇学社原样）。 */
  label?: string
  /** 是否可被「下一键」高亮 —— 装饰键（Tab/Caps/Enter/Ctrl 那批）不参与。 */
  hittable: boolean
  /**
   * 这个键归哪根手指 —— 「按指法分区上色」的皮肤靠它决定颜色。
   *
   * 直接查 `lib/fingering.KEY_FINGER_MAP`（指法真值表），不在渲染层另算一遍：
   * 配色分区与「下一键亮哪根手指」必须是同一份事实，否则用户会看到
   * 「键盘说这一区是左手中指，提示却亮在别处」。
   *
   * `undefined` = 功能键（Tab/Caps/Enter/Ctrl/Shift 那批），分区皮肤里统一画灰。
   */
  finger?: FingerId
}

/**
 * 5 行键帽 id 表（顺序与 `KEYBOARD_ROWS` 逐行对齐）。
 *
 * 这串 id 的物理含义按标准 ANSI QWERTY 排：R2 行首的 k3 是 Tab、R3 行首是
 * Caps、R4 两端各一个 k4 是左右 Shift、R5 中间那个 425px 的 k5 是空格。
 * 宽度一律从 `KEYBOARD_ROWS` 取，这里只写「这个位置是哪个键」。
 */
const ROW_IDS: PkbKeyId[][] = [
  [
    "`", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", "backspace",
  ],
  ["tab", "q", "w", "e", "r", "t", "y", "u", "i", "o", "p", "[", "]", "\\"],
  ["caps", "a", "s", "d", "f", "g", "h", "j", "k", "l", ";", "'", "enter"],
  ["shift-left", "z", "x", "c", "v", "b", "n", "m", ",", ".", "/", "shift-right"],
  ["ctrl-left", "meta-left", "alt-left", "space", "alt-right", "meta-right", "ctrl-right"],
]

/**
 * 可高亮的键 id 集合。
 *
 * 与 `KEY_FINGER_MAP`（指法真值表）对齐地写出来 —— 凡是能算出「该用哪根手指」
 * 的键，这里都该能被点亮；`backspace`/`tab`/`caps`/`enter`/`ctrl` 这些
 * 没有指法定义的键不在其中（它们不是句子里会出现的字符）。
 */
const HITTABLE: ReadonlySet<string> = new Set([
  ...Object.keys(KEY_FINGER_MAP).map((k) => (k === " " ? "space" : k)),
  "shift-left",
  "shift-right",
])

/**
 * 键 id → 手指。分区皮肤的唯一配色依据。
 *
 * - 字母 / 数字 / 符号：直接查 `KEY_FINGER_MAP`（真值表里空格的键名是 `" "`）；
 * - 空格：拇指（`th`）。分区皮肤把它画成功能键色，与参考图一致 —— 拇指区
 *   独占一整块 425px，给它上色反而会让底部横条抢视线；
 * - Shift / Tab / Caps / Enter / Ctrl / Backspace：属于**功能键**，返回
 *   `undefined`（不是"查不到"，是刻意不给分区色）。
 */
export function pkbFingerForKey(id: PkbKeyId): FingerId | undefined {
  if (id === "space") return KEY_FINGER_MAP[" "]
  return KEY_FINGER_MAP[id]
}

/**
 * 手指的**短名**，印在键帽上（键盘膜那种「字母 + 小字」的写法）。
 *
 * 为什么不用 `lib/fingering.FINGERS[].label`（"左手小指"）：键帽只有 40px 宽，
 * 四个字放不下；而且左右手是靠**颜色**区分的，字再写一遍「左右"是冗余。
 * 这与参考的键膜一致：左右手同色系 + 同一个小字，看色就知道哪只手。
 */
export const PKB_FINGER_SHORT: Readonly<Record<FingerId, string>> = {
  lp: "小指",
  lr: "无名",
  lm: "中指",
  li: "食指",
  th: "大拇指",
  ri: "食指",
  rm: "中指",
  rr: "无名",
  rp: "小指",
}

/** 参与分区上色的 8 根手指（不含拇指 —— 拇指只按空格，见 `pkbFingerForKey`）。 */
export const PKB_ZONE_FINGERS: readonly FingerId[] = [
  "lp", "lr", "lm", "li", "ri", "rm", "rr", "rp",
]

/**
 * 新版键盘的 5 行布局。
 *
 * 逐行从 `KEYBOARD_ROWS` 取宽度、从 `ROW_IDS` 取身份 —— 行数/列数对不上时
 * 直接抛错（构建期就能发现），而不是渲染出一个错位的键盘。
 */
export const PKB_ROWS: PkbKeyCap[][] = KEYBOARD_ROWS.map((row, r) => {
  const ids = ROW_IDS[r]
  if (!ids || ids.length !== row.length) {
    throw new Error(
      `practice-keyboard: 第 ${r + 1} 行键帽数对不上（布局 ${row.length} / id ${ids?.length ?? 0}）`,
    )
  }
  return row.map((cap, c) => {
    const id = ids[c]
    const isShift = id === "shift-left" || id === "shift-right"
    return {
      id,
      w: cap.w,
      // 字母沿用原键盘的 label（26 个字母）；Shift 补一个 ⇧ —— 只高亮一个
      // 没有任何标记的方框，用户没法把它和「Shift 键」联系起来。
      label: cap.label ? cap.label.toUpperCase() : isShift ? "⇧" : undefined,
      hittable: HITTABLE.has(id),
      finger: pkbFingerForKey(id),
    }
  })
})

/** 「下一键」需要点亮的键位。 */
export interface PkbActiveKeys {
  /** 基准键的 `data-key`（小写，空格是 `"space"`）；算不出来时为 null。 */
  key: string | null
  /** 需要按住的 Shift 侧（跨手原则；不需要 Shift 时为 null）。 */
  shift: "left" | "right" | null
  /** 该用哪根手指按基准键（供无障碍文案 / 调试用）。 */
  finger: FingerId | null
}

const EMPTY_ACTIVE: PkbActiveKeys = { key: null, shift: null, finger: null }

/**
 * 当前该按的字符 → 需要高亮的键（基准键 + Shift 侧）。
 *
 * 语义与现有键盘一致（都走 `lib/fingering.keySpec`），额外算出 Shift：
 *   - 小写字母 / 数字 → 只亮基准键；
 *   - 大写字母 / 上档符号 → 基准键 + **另一只手**的 Shift（跨手原则，
 *     与 `shiftHandFor` 同源，不做第二套判断）；
 *   - 空格 → 只亮空格键（拇指，不涉及 Shift）；
 *   - 中文/emoji/空值 → 什么都不亮（不是英文键入的一部分）。
 */
export function pkbActiveKeys(char?: string | null): PkbActiveKeys {
  if (!char) return EMPTY_ACTIVE
  const spec = keySpec(char)
  if (!spec) return EMPTY_ACTIVE
  const key = spec.key === " " ? "space" : spec.key
  if (!spec.shift) return { key, shift: null, finger: spec.finger }
  const hand = shiftHandFor(spec.finger)
  return {
    key,
    // "rp" = 右小指 → 右侧 Shift；"lp" = 左小指 → 左侧 Shift。拇指不出 Shift。
    shift: hand === "rp" ? "right" : hand === "lp" ? "left" : null,
    finger: spec.finger,
  }
}

/** `pkbActiveKeys().shift` → 布局里的键 id。 */
function shiftKeyId(side: "left" | "right" | null): PkbKeyId | null {
  if (side === "left") return "shift-left"
  if (side === "right") return "shift-right"
  return null
}

/**
 * 某个键帽此刻该带哪些状态类。
 *
 * 分成两个布尔量而不是直接拼字符串，是为了单测能断言语义（而不是断言类名
 * 的先后顺序 —— 那种测试一改样式就碎）。
 *
 * 语义与现有键盘对齐：`nextChar` 是「本该按的字符」，`errorKey` 是答错时
 * 回传的「正确起手字符」（`setFingeringErrorKey(wrong[0].expected.charAt(0))`）。
 * 两者都走同一套换算法，所以红色高亮落在的键与蓝色高亮完全同源 —— 不会出现
 * 「提示亮 A、报错亮别的」那种两套判断。
 */
export function pkbKeyState(input: {
  id: PkbKeyId
  nextChar?: string | null
  errorKey?: string | null
}): { active: boolean; error: boolean } {
  const active = pkbActiveKeys(input.nextChar)
  const wrong = pkbActiveKeys(input.errorKey)
  return {
    active: input.id === active.key || input.id === shiftKeyId(active.shift),
    error: input.id === wrong.key,
  }
}
