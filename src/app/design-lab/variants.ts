/**
 * 十三套方案的标识（纯数据，无 "use client"）。
 *
 * 单独一个文件是因为：客户端组件（DesignLabView）导出的一切都会被当成
 * **客户端函数**，服务端页面（page.tsx）直接调用就会报
 * "Attempted to call … from the server but it is on the client"。
 * 把取值校验与类型放在这份无指令的模块里，两端都能 import。
 *
 * ── 两批方案（2026-11）────────────────────────────────────────────────────
 *
 * **第二批 I–M 才是对准 K12 的**（中小学生 + 家长）：
 *   I 糖果课堂 —— 大圆角、糖果色、吉祥物、星星金币（参考斑马/洪恩）
 *   J 成长树  —— 养成叙事：练完长果实（参考小猴启蒙）
 *   K 学习中心 —— 课程 banner + 今日任务 + 学情（参考学而思/猿辅导）
 *   L 贴纸手账 —— 纸感、便签、红笔批改（参考低龄绘本 App）
 *   M 家长台  —— 首页先给家长看：孩子状态 / 今天 / 本周 / 证据
 *
 * 第一批 A–H 是早期探索，多数偏"成人效率工具"或"营销页"语言（尤其 D 杂志式、
 * E 清单式、G 深色仪表盘），**不建议用于 K12**，保留只为对照。
 */

export type Variant =
  | "a" | "b" | "c" | "d" | "e" | "f" | "g" | "h"
  | "i" | "j" | "k" | "l" | "m"
  | "n" | "o" | "p" | "q" | "r"
  | "s"

export interface VariantMeta {
  key: Variant
  name: string
  tagline: string
}

/**
 * 第三批 N–R：**PC 宽屏向**（产品主要在电脑上用，2026-11 用户明确要求参考
 * PC 端学习网站）。这一批才是默认展示的：
 *
 *   N 成长岛  —— PC 三栏（左导航 / 中岛屿画布 / 右任务榜），成长树的宽屏版
 *   O 成长路径 —— 中间一条纵向交错关卡路径 + 右栏奖励（Duolingo Web 式）
 *   P 周课表  —— 7 列 × 4 时段的大课表，今天整列高亮（学而思 PC 式）
 *   Q 课本阅读 —— 左目录 / 中一页课文 / 右生词笔记（微信读书式）
 *   R 练习台  —— 首页即练：题面 + 输入 + 指法提示 + 讲解并排
 */
export const VARIANTS_PC: VariantMeta[] = [
  { key: "s", name: "S · 喵窝（猫咪主题）", tagline: "整页养一只猫：爪印进度 + 小鱼干 + 猫图鉴" },
  { key: "n", name: "N · 成长岛", tagline: "PC 三栏：左导航 / 中间岛屿 / 右边任务榜" },
  { key: "o", name: "O · 成长路径", tagline: "纵向交错关卡，一条真正走得下去的路径" },
  { key: "p", name: "P · 周课表", tagline: "7 列 × 4 时段大课表，今天整列高亮" },
  { key: "q", name: "Q · 课本阅读", tagline: "左目录 / 中课文 / 右生词，像翻开一页书" },
  { key: "r", name: "R · 练习台", tagline: "首页即练：题面 + 输入 + 指法 + 讲解同屏" },
]

/** 对准 K12 的一批（第二批，通用形态） */
export const VARIANTS_K12: VariantMeta[] = [
  { key: "i", name: "I · 糖果课堂", tagline: "糖果色 + 吉祥物 + 星星金币，孩子自己会点" },
  { key: "j", name: "J · 成长树", tagline: "练完长果实，把练习养成自己的小树" },
  { key: "k", name: "K · 学习中心", tagline: "课程 + 今日任务 + 学情，家长最认这套" },
  { key: "l", name: "L · 贴纸手账", tagline: "纸感 + 贴纸 + 红笔批改，低龄段" },
  { key: "m", name: "M · 家长台", tagline: "首页先给家长看：孩子状态 → 本周 → 证据" },
]

/** 早期探索（偏成人工具/营销页语言，仅作对照） */
export const VARIANTS_EARLY: VariantMeta[] = [
  { key: "a", name: "A · 陪伴式", tagline: "先安抚，再练：今天 15 分钟就够" },
  { key: "b", name: "B · 报告式", tagline: "结论先行：这周比上周多练了多少" },
  { key: "c", name: "C · 闯关式", tagline: "关卡 + 金币 + 连击，孩子自己要着玩" },
  { key: "d", name: "D · 杂志式", tagline: "一句一句读下去，像翻一本育儿杂志" },
  { key: "e", name: "E · 清单式", tagline: "今天三件事，做完就收工" },
  { key: "f", name: "F · 小班课", tagline: "有课表、有作业、有老师评语" },
  { key: "g", name: "G · 深色专业", tagline: "深色仪表盘，一屏看完趋势" },
  { key: "h", name: "H · 便当盒", tagline: "大大小小的卡片，扫一眼就知道" },
]

export const VARIANTS: VariantMeta[] = [...VARIANTS_PC, ...VARIANTS_K12, ...VARIANTS_EARLY]

const ALL_KEYS = VARIANTS.map((v) => v.key)

/** 合法取值；其它（含 undefined）一律回落到默认值 I */
export const DEFAULT_VARIANT: Variant = "s"

export function normalizeVariant(raw: string | string[] | undefined): Variant {
  const q = Array.isArray(raw) ? raw[0] : raw
  return q && (ALL_KEYS as string[]).includes(q) ? (q as Variant) : DEFAULT_VARIANT
}
