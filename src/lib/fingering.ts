/**
 * 指法练习的键盘知识库 —— 纯数据模块，客户端与服务端（测试）共用。
 *
 * 职责只有三件事：
 *   1. 每个字符应该用哪根手指按（标准美式 QWERTY 触键指法）；
 *   2. 一个待输入字符 → 「基准键位 + 是否需要 Shift」的换算；
 *   3. 虚拟键盘的行布局（渲染用）。
 *
 * 指法数据与姿势组命名参考 vkeyboardhand（github.com/ayuday/vkeyboardhand，MIT，
 * 其 hand.svg 随本仓静态资源分发：public/fingering/hand.svg，许可证见同目录
 * LICENSE-vkeyboardhand）。手指命名、键盘 DOM 布局与渲染样式全部按本仓主题实现。
 *
 * 纯净模块：不 import React、不碰 DOM。`FingeringGuide`（学习/听写内嵌指法提示）是它的主要消费方。
 */

/** 手指编号：l/r=左/右手，p/r/m/i=小指/无名指/中指/食指，th=拇指（空格）。 */
export type FingerId = "lp" | "lr" | "lm" | "li" | "th" | "ri" | "rm" | "rr" | "rp"

/** 手指中文名。配色不放这里：颜色归 CSS（浅色主题要整组换），避免两处真值漂移。 */
export const FINGERS: Record<FingerId, { label: string }> = {
  lp: { label: "左手小指" },
  lr: { label: "左手无名指" },
  lm: { label: "左手中指" },
  li: { label: "左手食指" },
  th: { label: "拇指" },
  ri: { label: "右手食指" },
  rm: { label: "右手中指" },
  rr: { label: "右手无名指" },
  rp: { label: "右手小指" },
}

/** 左手手指集合 —— 判断「该按哪边的 Shift」用。 */
const LEFT_HAND_FINGERS: ReadonlySet<FingerId> = new Set(["lp", "lr", "lm", "li"])

/**
 * 基准键位 → 手指。键名一律小写（需要 Shift 的符号先经过 SHIFT_MAP 还原基准键）。
 *
 * 映射是标准触键指法：左手小指管 `1qaz，右手小指管 0p;'/，
 * 食指各管两列（li: 45rtfgvb，ri: 67yuhjnm），空格归拇指。
 */
export const KEY_FINGER_MAP: Readonly<Record<string, FingerId>> = {
  "`": "lp", "1": "lp", "q": "lp", "a": "lp", "z": "lp",
  "2": "lr", "w": "lr", "s": "lr", "x": "lr",
  "3": "lm", "e": "lm", "d": "lm", "c": "lm",
  "4": "li", "5": "li", "r": "li", "t": "li", "f": "li", "g": "li", "v": "li", "b": "li",
  " ": "th",
  "6": "ri", "7": "ri", "y": "ri", "u": "ri", "h": "ri", "j": "ri", "n": "ri", "m": "ri",
  "8": "rm", "i": "rm", "k": "rm", ",": "rm",
  "9": "rr", "o": "rr", "l": "rr", ".": "rr",
  "0": "rp", "-": "rp", "=": "rp", "p": "rp", "[": "rp", "]": "rp", "\\": "rp",
  ";": "rp", "'": "rp", "/": "rp",
}

/**
 * Shift + 基准键 → 上档字符 的反向表：上档字符 → 基准键。
 * 只收英文句子会出现的可打印 ASCII；句子里混进的其它符号（如中文标点）
 * 查不到就返回 null，由调用方决定怎么显示。
 */
export const SHIFT_MAP: Readonly<Record<string, string>> = {
  "~": "`", "!": "1", "@": "2", "#": "3", "$": "4", "%": "5",
  "^": "6", "&": "7", "*": "8", "(": "9", ")": "0",
  "_": "-", "+": "=", "{": "[", "}": "]", "|": "\\",
  ":": ";", '"': "'", "<": ",", ">": ".", "?": "/",
  // 大写字母不进这张表 —— 用 toLowerCase() 归一，省得 26 条重复映射。
}

/** 一次击键的完整规格：按哪个基准键、要不要 Shift、用哪根手指。 */
export interface KeySpec {
  /** 基准键（小写键帽或未加 Shift 的符号本身；空格是 " "）。 */
  key: string
  /** 是否需要按住 Shift 才能打出这个字符。 */
  shift: boolean
  /** 打这个字符用哪根手指（不含 Shift 那根）。 */
  finger: FingerId
}

/**
 * 把「句子里的一个字符」换算成击键规格。
 *
 * 规则：
 *   - 大写字母：基准键 = 小写形态，shift = true；
 *   - 上档符号（`!` `?` 等）：经 SHIFT_MAP 还原基准键，shift = true；
 *   - 空格：拇指，shift = false；
 *   - 其余按 KEY_FINGER_MAP 直查；
 *   - 查不到（中文、emoji、控制字符……）返回 null —— 指法练习只管英文键入，
 *     这类字符在句子清洗阶段就不该出现，渲染层跳过即可。
 */
export function keySpec(char: string): KeySpec | null {
  if (char.length !== 1) return null
  if (char === " ") return { key: " ", shift: false, finger: "th" }
  const lower = char.toLowerCase()
  const base = SHIFT_MAP[char] ?? lower
  const finger = KEY_FINGER_MAP[base]
  if (!finger) return null
  // char 与基准键不同，当且仅当它走了 SHIFT_MAP 或大写归一 —— 这正是「要按 Shift」。
  return { key: base, shift: char !== base, finger }
}

/** 「下一个字符需要按哪根 Shift」—— 跨手原则：按基准键的那只手不出 Shift，
 * 由另一只手的小指补 Shift（左手指法 → 右 Shift，反之亦然）。 */
export function shiftHandFor(finger: FingerId): FingerId | null {
  if (finger === "th") return null
  return LEFT_HAND_FINGERS.has(finger) ? "rp" : "lp"
}

/** 该手指属不属于左手（拇指不算任何一只手，返回 false）。 */
export function isLeftHand(finger: FingerId): boolean {
  return LEFT_HAND_FINGERS.has(finger)
}

/**
 * 基准键 → 手部姿势组（hand.svg 里 `<g id="hand-…">` 的 id 去掉 `hand-` 前缀）。
 *
 * 组名是 vkeyboardhand hand.svg 的原始命名：字母/数字就是字符本身，符号用
 * 英文单词（句号是 dot 不是 period，引号是 single-quote，方括号是
 * left/right-center-bracket，反引号是 tilda）。查不到的键（中文标点等）
 * 由调用方回退成双手自然姿势。
 */
export const HAND_POSE_BY_KEY: Readonly<Record<string, string>> = Object.freeze({
  ...Object.fromEntries("abcdefghijklmnopqrstuvwxyz0123456789".split("").map((ch) => [ch, ch])),
  " ": "space",
  "`": "tilda",
  "-": "minus",
  "=": "equal",
  "[": "left-center-bracket",
  "]": "right-center-bracket",
  "\\": "backslash",
  ";": "semicolon",
  "'": "single-quote",
  ",": "comma",
  ".": "dot",
  "/": "slash",
})

/**
 * 虚拟键盘行布局 —— 哇学社练习页 Keyboard 组件的 1:1 复刻
 * （index-CQ_9k09F.css data-v-1d7d942b 实测，其 html 根字号固定 16px，
 * px = rem×16）：
 *   - 5 行：R1=13×k1+k2；R2=k3+QWERTYUIOP+3×k1；R3=k3+ASDFGHJKL+2×k1+k3；
 *     R4=k4+ZXCVBNM+3×k1+k4；R5=3×k1+k5+3×k1；
 *   - 只有 26 个字母有 label/key（数字行与功能键一律无字装饰帽）；
 *   - 键帽宽 40（k1）/ 72（k2）/ 80（k3）/ 104（k4）/ 425.14（k5 空格）；
 *   - 每行 justify-between 撑满容器；行内自然宽最大 760（R2），加键盘
 *     padding 8.57×2 = 777.14 为键盘整体宽 —— 手部 SVG 按 777.14×1.3 定位。
 */
export interface KeyCap {
  /** 键帽宽度 px（哇学社 k1–k5 档位）。 */
  w: number
  /** 键帽文字（仅 26 个字母；功能键/装饰帽无字）。 */
  label?: string
  /** data-key（仅字母；keyActive/keyError 定位用）。 */
  key?: string
}

/** 哇学社键帽五档宽度（px，2.5/4.5/5/6.5/26.57143rem）。 */
export const KEY_WIDTH = { k1: 40, k2: 72, k3: 80, k4: 104, k5: 425.142857 } as const

/** .keyItem 的左右内边距（.35714rem = 5.714286px，行宽计算要用两倍）。 */
export const KEYBOARD_ITEM_PAD = 5.714286
/** .keyboard 的内边距（.53571rem = 8.571429px）。 */
export const KEYBOARD_PAD = 8.571429

const deco = (w: number): KeyCap => ({ w })
const letter = (ch: string): KeyCap => ({ w: KEY_WIDTH.k1, label: ch, key: ch })

export const KEYBOARD_ROWS: KeyCap[][] = [
  [
    ...Array.from({ length: 13 }, () => deco(KEY_WIDTH.k1)),
    deco(KEY_WIDTH.k2),
  ],
  [
    deco(KEY_WIDTH.k3),
    ..."qwertyuiop".split("").map(letter),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
  ],
  [
    deco(KEY_WIDTH.k3),
    ..."asdfghjkl".split("").map(letter),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k3),
  ],
  [
    deco(KEY_WIDTH.k4),
    ..."zxcvbnm".split("").map(letter),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k4),
  ],
  [
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k5),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
    deco(KEY_WIDTH.k1),
  ],
]

/** 各行自然宽（键宽 + 每帽 2×KEYBOARD_ITEM_PAD）：哇学社实测 R2=760 最大。 */
export function keyboardRowWidths(): number[] {
  return KEYBOARD_ROWS.map((row) =>
    row.reduce((sum, cap) => sum + cap.w + 2 * KEYBOARD_ITEM_PAD, 0),
  )
}

/** 键盘整体宽 = 最宽行 + 2×KEYBOARD_PAD（哇学社实测 777.14）。 */
export function keyboardOuterWidth(): number {
  return Math.max(...keyboardRowWidths()) + 2 * KEYBOARD_PAD
}
