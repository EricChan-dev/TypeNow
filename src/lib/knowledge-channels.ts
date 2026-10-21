/**
 * 知识库频道注册表 —— 六频道的唯一事实源。
 *
 * 为什么要有这一份：
 *   · hub 页的 6 张卡片、频道页的路由校验、admin 的频道下拉、生成脚本的参数
 *     校验全都从这一个数组派生，避免"加了个频道忘了某处"；
 *   · 音标 / 16 时态 两个频道**不落库**（沿用既有独立页面），用 external + href
 *     表达；另外四个走 knowledge_lessons 表，卡片上的「N 篇」由 API 现查。
 *
 * accent 用固定十六进制而不是 class 字符串：卡片配色要按频道动态上色，
 * 写成 class 会被 Tailwind 的静态扫描漏掉（这些颜色不在既有 token 里）。
 */

export interface KnowledgeChannelAccent {
  /** 强调色：标题小字、图标前景、「进入频道」 */
  fg: string
  /** 图标底 */
  iconBg: string
  /** 课时胶囊底 */
  pillBg: string
  /** 课时胶囊字色 */
  pillFg: string
}

export interface KnowledgeChannel {
  key: string
  /** 中文名 */
  name: string
  /** 英文小标（卡片上的 SUBTITLE） */
  enTitle: string
  /** 一句话介绍（自写，不用竞品文案） */
  description: string
  /** 三个特性短句 */
  features: [string, string, string]
  /** 卡片右下角水印 emoji */
  watermark: string
  /** lucide 图标名（组件侧做映射，避免 lib 直接依赖 React 组件） */
  icon: "mic" | "clock" | "book" | "library" | "message" | "coffee"
  /** 课时胶囊上的文案：DB 频道用「N 篇」，external 用固定值 */
  badge: string
  /** external = 直接跳既有页面；db = 进 /home/knowledge/<key> */
  kind: "external" | "db"
  /** kind=external 时的目标地址 */
  href?: string
  accent: KnowledgeChannelAccent
}

export const KNOWLEDGE_CHANNELS: KnowledgeChannel[] = [
  {
    key: "phonetics",
    name: "国际音标",
    enTitle: "英式音标 BRITISH PHONETICS",
    description: "从单个音素到连读弱读，按发音部位逐个纠正，把中式口音改成可听辨的英音。",
    features: ["48 个音素逐个拆解", "发音部位口型示意", "易混音对比听辨"],
    watermark: "🎙️",
    icon: "mic",
    badge: "48 音标",
    kind: "external",
    href: "/home/phonetics",
    accent: { fg: "#e11d48", iconBg: "#fff1f2", pillBg: "#ffe4e6", pillFg: "#e11d48" },
  },
  {
    key: "tenses",
    name: "16 时态",
    enTitle: "英语时态 TENSES",
    description: "把时间和体两个维度拆成一张表，用坐标定位 16 种时态，公式与例句对照记忆。",
    features: ["时间 × 体 16 格矩阵", "公式 + 例句并排对照", "易混时态成对辨析"],
    watermark: "⏳",
    icon: "clock",
    badge: "16 时态",
    kind: "external",
    href: "/home/tenses",
    accent: { fg: "#7c3aed", iconBg: "#f5f3ff", pillBg: "#ede9fe", pillFg: "#6d28d9" },
  },
  {
    key: "grammar",
    name: "核心语法",
    enTitle: "语法 GRAMMAR",
    description: "从句法成分追到句子结构，把零散规则串成一张网，长难句也能拆开看。",
    features: ["句子成分与语序", "三大从句逐类拆解", "高频易错点归纳"],
    watermark: "📘",
    icon: "book",
    badge: "N 篇",
    kind: "db",
    accent: { fg: "#4f46e5", iconBg: "#eef2ff", pillBg: "#e0e7ff", pillFg: "#4f46e5" },
  },
  {
    key: "vocabulary",
    name: "词汇宝典",
    enTitle: "词汇 VOCABULARY",
    description: "按场景和词根两条线归类，讲清近义词的差别和固定搭配，背一个会一串。",
    features: ["近义辨析讲透差别", "高频固定搭配", "词根词缀记忆线"],
    watermark: "📚",
    icon: "library",
    badge: "N 篇",
    kind: "db",
    accent: { fg: "#059669", iconBg: "#ecfdf5", pillBg: "#d1fae5", pillFg: "#059669" },
  },
  {
    key: "phrases",
    name: "常用句型",
    enTitle: "句型 PHRASES",
    description: "把高频口语句型做成可替换的框架，换个词就能用，开口不用现想句子。",
    features: ["可直接套用的框架", "转折与衔接句型", "分场景即学即用"],
    watermark: "💬",
    icon: "message",
    badge: "N 篇",
    kind: "db",
    accent: { fg: "#0369a1", iconBg: "#f0f9ff", pillBg: "#e0f2fe", pillFg: "#0369a1" },
  },
  {
    key: "daily",
    name: "日常英文",
    enTitle: "日常 DAILY",
    description: "还原点单、问路、开会这些真实场景，学能当场说出口的表达，而不是课本句。",
    features: ["真实生活场景对话", "地道说法与俚语", "社交场合礼貌用语"],
    watermark: "☕",
    icon: "coffee",
    badge: "N 篇",
    kind: "db",
    accent: { fg: "#d97706", iconBg: "#fffbeb", pillBg: "#fef3c7", pillFg: "#d97706" },
  },
]

/** 落库的频道（admin 下拉、生成脚本、公开列表接口都只认这四个） */
export const DB_CHANNEL_KEYS = KNOWLEDGE_CHANNELS.filter((c) => c.kind === "db").map((c) => c.key)

export const DB_CHANNELS = KNOWLEDGE_CHANNELS.filter((c) => c.kind === "db")

export function findChannel(key: string): KnowledgeChannel | undefined {
  return KNOWLEDGE_CHANNELS.find((c) => c.key === key)
}

/** 只有落库频道才允许建文章；external 频道走既有页面 */
export function isDbChannel(key: string): boolean {
  return DB_CHANNEL_KEYS.includes(key)
}

/** DB 频道的课时胶囊文案（API 查到篇数后填） */
export function lessonBadge(channel: KnowledgeChannel, count: number): string {
  return channel.kind === "db" ? `${count} 篇` : channel.badge
}
