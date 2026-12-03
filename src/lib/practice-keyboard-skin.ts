/**
 * 练习页键盘的「风格」（皮肤）模型 + 本地偏好存储。
 *
 * 沿革（2026-11）：
 *   1. 第一版是「现有键盘不动 + 复制一套做几种风格」，默认值 `classic` 指向
 *      原来那块 `.fg-*` 键盘（哨兵值，无 CSS）。
 *   2. 用户随即定了方向：**经典换成磨砂玻璃当默认**，只保留糖果，其余下掉，
 *      并再设计一批更花哨的。于是 `classic` 从类型与清单里移除、默认值改成
 *      `frost`。
 *   3. 第二批（彩虹 / 馒头 / 果冻 / 镭射全息 / 马卡龙 / 樱花）上线后，用户只
 *      留下**馒头**和**糖果**，其余又下掉一轮。
 *   4. 用户随后拿一张「键盘指法分区标准」示意图，要求按**手指覆盖区**上色。
 *      于是有了 `zones / zones-soft / zones-glow` 三套 —— 配色依据统一是
 *      `data-finger`（见 practice-keyboard.css 的 zones 段）。
 *   5. 再一张「指法练习打字键盘膜」图：分区色 + 键帽上印手指名。于是
 *      `keymap*` 三套 —— 同一套 `data-finger`，多显示一行铭文。
 *   6. 2026-11-23 用户要求下掉「分区·霓虹 / 分区·奶油 / 键膜·暗夜」，只留
 *      海军蓝、薄荷与造型款；被删的 id 进入 `RETIRED_PKB_SKINS` 迁移。
 *   7. 2026-12-01 参考实体键盘风格（哇学社）让「暗夜机械 / 奶油复古」两套进表
 *      比稿；用户拍板都不要，同日下架迁回默认（进 RETIRED_PKB_SKINS 迁移）。
 *
 * 四轮下架共留下 15 个 retired id（见 `RETIRED_PKB_SKINS`）。它们必须被
 * **迁移**而不是丢弃：把下架的 id 交给 CSS，`data-skin` 匹配不到任何规则，
 * 用户会看到一块**没有任何样式的裸键盘**。
 *
 * 状态管理沿用站内约定（不引 Context，见 CLAUDE.md）：`useSyncExternalStore`
 * + 订阅式模块 —— 与 `lib/sfx.ts` 同一套。练习页的键盘开关在「更多设置」模态
 * 框里，键盘本体在内容区，两处必须读同一个值。
 */

/** 可选的键盘风格。全部有对应 CSS（`app/home/learn/practice-keyboard.css`）。 */
export type PracticeKeyboardSkin =
  | "classic"
  | "candy-ribbon"
  | "cloud-rainbow"
  | "honey-bear"
  | "cute-cat"
  | "sakura-jelly"
  | "forest-wood"
  | "cyber-mech"

export interface PracticeKeyboardSkinMeta {
  id: PracticeKeyboardSkin
  /** 选择器里显示的名字。 */
  label: string
  /** 一句话说明风格取向（预览页与设置项共用）。 */
  hint: string
  /** 这套皮肤的明暗倾向：`auto` 跟着练习页主题走，其余是固定色调。 */
  tone: "auto" | "dark" | "light"
  /** 图片皮肤的透明底 WebP 路径（位于 `public/keyboards/`）；纯 CSS 皮肤不填。 */
  image?: string
}

/**
 * 顺序 = 设置里下拉的顺序。
 *
 * `zones`（分区·海军蓝）排第一：它是默认值（2026-11-19 用户改回）。
 * 分区色是功能而不是装饰 —— 同一根手指管的键同色，照着颜色就能找手。
 * `frost` 紧随其后，`tone: "auto"` 跟随练习页主题。
 * 其后是两条同源的产品线：
 *   · `zones`   —— 分区画法（海军蓝，唯一保留的一套）；
 *   · `keymap*` —— 同一套分区色，再加键帽上那行「小指/无名/中指/食指」铭文
 *                   （参考指法键盘膜：色记位置、字记手指）。
 * 最后是两套更造型化的：馒头（浅色圆润）、糖果（深色粉紫）。
 *
 * 2026-12-01 让两套实体感皮肤进表并肩比稿：暗夜机械（深色）、奶油复古（浅色）；
 * 用户拍板都不要，同日下架迁回默认 —— 清单回到 6 套。
 *
 * 2026-11-23 又下掉三套（分区·霓虹 / 分区·奶油 / 键膜·暗夜）：选择器越长，
 * 用户越难选（当时只剩「默认 + 跟随主题 + 键膜 + 两套造型」五档）。
 *
 * 不要再往这里赛实验品。第一版一口气上过 6 套，用户最后只留了 2 套 ——
 * 选择器太长本身就是一种成本。要试新皮肤，先在 `/keyboard-lab` 里评，
 * 定了再进这张表。
 *
 * 例外：经用户授权的比稿皮肤可先进表并肩展示（如 2026-12-01 的暗夜机械 /
 * 奶油复古），定稿落选者移入 RETIRED_PKB_SKINS，不留在表里。
 */
export const PKB_SKIN_LIST: readonly PracticeKeyboardSkinMeta[] = [
  {
    id: "classic",
    label: "默认经典",
    hint: "原版极简纯平半透键帽，轻巧清爽不抢视线；跟随深/浅主题",
    tone: "auto",
  },
  {
    id: "candy-ribbon",
    label: "糖果蝴蝶结",
    hint: "奶油黄外框 + 粉白斜纹边 + 立体蝴蝶结与丰富可爱贴贴，马卡龙糖果键帽",
    tone: "light",
    image: "/keyboards/candy-ribbon.webp",
  },
  {
    id: "cloud-rainbow",
    label: "云朵彩虹",
    hint: "天空蓝云朵波浪外框 + 顶部小彩虹，蓝白紫柔和软萌键帽与云朵贴贴",
    tone: "light",
    image: "/keyboards/cloud-rainbow.webp",
  },
  {
    id: "honey-bear",
    label: "小熊蜂蜜",
    hint: "焦糖吐司小熊耳底座 + 金色滴落蜂蜜，奶白蜂蜜黄软萌键帽与小蜜蜂贴贴",
    tone: "light",
    image: "/keyboards/honey-bear.webp",
  },
  {
    id: "cute-cat",
    label: "奶油萌猫",
    hint: "暖奶茶色小猫耳圆润底座 + 奶油蜜桃布丁键帽，空格与功能键印有猫爪小猫",
    tone: "light",
    image: "/keyboards/cute-cat.webp",
  },
  {
    id: "sakura-jelly",
    label: "樱花果冻",
    hint: "半透明樱花粉水晶亚克力边框 + 水润粉白果冻键帽与精致樱花瓣点缀",
    tone: "light",
    image: "/keyboards/sakura-jelly.webp",
  },
  {
    id: "forest-wood",
    label: "森系原木",
    hint: "胡桃木 CNC 实木边框 + 燕麦白抹茶绿 PBT 机械键帽，温润护眼",
    tone: "light",
    image: "/keyboards/forest-wood.webp",
  },
  {
    id: "cyber-mech",
    label: "赛博机械",
    hint: "深空黑机甲金属外壳 + 哑光炭黑机械键帽与青紫渐变 RGB 轴体背光",
    tone: "dark",
    image: "/keyboards/cyber-mech.webp",
  },
]

const SKIN_IDS: ReadonlySet<string> = new Set(PKB_SKIN_LIST.map((s) => s.id))

/**
 * 默认风格 —— 用户没选过时看到的那一套。
 *
 * 沿革：磨砂玻璃 → 分区·海军蓝（2026-11）→ 分区·奶油（2026-11-07）→
 *       **分区·海军蓝**（2026-11-19 用户改回）。
 *
 * 用户 2026-11-19 的要求很直接：默认就用分区海军蓝。分区色是功能而不是装饰 ——
 * 同一根手指管的键同色，照着颜色就能找手，这是这套皮肤唯一的卖点，深底也确实
 * 更贴指法示意图的观感。想换浅色的用户在设置里挑「键膜·薄荷」「键膜·奶油」
 * 或「馒头键盘」即可。
 */
export const DEFAULT_PKB_SKIN: PracticeKeyboardSkin = "classic"

/** localStorage 键名。与站内其它练习偏好同一命名风格（`typenow.practice.*`）。 */
export const PKB_SKIN_STORAGE_KEY = "typenow.practice.keyboardSkin"

/**
 * 已下架的皮肤 id → 迁移目标。
 *
 * 历史下架皮肤全部落到默认皮肤（现在是 `classic`；跟着 `DEFAULT_PKB_SKIN` 走，
 * 换默认值时这里不会漏）。
 * 用户只是丢掉一个审美偏好，不会丢掉键盘 —— 这比"字面尊重旧值"重要。
 */
export const RETIRED_PKB_SKINS: Readonly<Record<string, PracticeKeyboardSkin>> = {
  frost: DEFAULT_PKB_SKIN,
  neon: DEFAULT_PKB_SKIN,
  keycap: DEFAULT_PKB_SKIN,
  paper: DEFAULT_PKB_SKIN,
  line: DEFAULT_PKB_SKIN,
  rainbow: DEFAULT_PKB_SKIN,
  jelly: DEFAULT_PKB_SKIN,
  holo: DEFAULT_PKB_SKIN,
  macaron: DEFAULT_PKB_SKIN,
  sakura: DEFAULT_PKB_SKIN,
  zones: DEFAULT_PKB_SKIN,
  "zones-soft": DEFAULT_PKB_SKIN,
  "zones-glow": DEFAULT_PKB_SKIN,
  "keymap-night": DEFAULT_PKB_SKIN,
  mecha: DEFAULT_PKB_SKIN,
  cream: DEFAULT_PKB_SKIN,
  keymap: DEFAULT_PKB_SKIN,
  "keymap-cream": DEFAULT_PKB_SKIN,
  mantou: DEFAULT_PKB_SKIN,
  candy: DEFAULT_PKB_SKIN,
}

/** 是否是一个当前可用的风格 id。 */
export function isPkbSkin(value: unknown): value is PracticeKeyboardSkin {
  return typeof value === "string" && SKIN_IDS.has(value)
}

/**
 * 把 localStorage 里的任意字符串收敛成合法风格。
 *
 * 三档：现役 → 原样；已下架 → 迁移到默认；其它脏数据 → 默认。
 * 一律回落到默认而不是「保留未知值」，因为未知的 `data-skin` 会让键盘
 * 一块样式都匹配不到（裸键盘比换一套皮肤糟糕得多）。
 */
export function normalizePkbSkin(raw: string | null | undefined): PracticeKeyboardSkin {
  if (isPkbSkin(raw)) return raw
  if (typeof raw === "string" && raw in RETIRED_PKB_SKINS) return RETIRED_PKB_SKINS[raw]
  return DEFAULT_PKB_SKIN
}

/** 风格 id → 元信息（未知值回落到默认皮肤的元信息）。 */
export function pkbSkinMeta(skin: PracticeKeyboardSkin): PracticeKeyboardSkinMeta {
  return PKB_SKIN_LIST.find((s) => s.id === skin) ?? PKB_SKIN_LIST[0]
}

/** 读当前风格。SSR / 无 localStorage 时返回默认值。 */
export function loadPkbSkin(): PracticeKeyboardSkin {
  if (typeof window === "undefined") return DEFAULT_PKB_SKIN
  try {
    return normalizePkbSkin(window.localStorage.getItem(PKB_SKIN_STORAGE_KEY))
  } catch {
    // 隐私模式下读不来，就当没选过 —— 与默认皮肤一致，不是错误。
    return DEFAULT_PKB_SKIN
  }
}

// ── 订阅（useSyncExternalStore）────────────────────────────────────────────

const listeners = new Set<() => void>()

function notify(): void {
  for (const listener of listeners) listener()
}

/** 写入风格。值没变就不通知（快照不变还通知会让 useSyncExternalStore 白跑一轮）。 */
export function setPkbSkin(skin: PracticeKeyboardSkin): void {
  if (typeof window === "undefined") return
  if (loadPkbSkin() === skin) return
  try {
    window.localStorage.setItem(PKB_SKIN_STORAGE_KEY, skin)
  } catch {
    /* 隐私模式写不进去：本次会话生效即可，不抛 */
  }
  notify()
}

/** 订阅风格变化，返回取消订阅函数。 */
export function subscribePkbSkin(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 客户端快照。返回字符串字面量，值不变时引用天然相等。 */
export function getPkbSkinSnapshot(): PracticeKeyboardSkin {
  return loadPkbSkin()
}

/** 首屏/服务端快照：恒为默认值，保证 SSR 输出与客户端首帧一致（不闪）。 */
export function getPkbSkinServerSnapshot(): PracticeKeyboardSkin {
  return DEFAULT_PKB_SKIN
}
