/**
 * 学员侧「AI 句子讲解」的展示清单与文案。
 *
 * 从组件里拆出来：vitest 是 node 环境跑不了 .tsx，
 * 字段清单/文案放这里才能被直接单测（组件侧用源码断言兜住引用关系）。
 */
import type { SentenceKnowledge } from "@/types/course"

/** 7 段讲解的渲染顺序与中文标签；标签与管理端 Drawer 同源并补「英文解释」 */
export const EXPLAIN_FIELDS: Array<{ key: keyof SentenceKnowledge; label: string }> = [
  { key: "chineseExplanation", label: "中文解释" },
  { key: "englishExplanation", label: "英文解释" },
  { key: "wordAnnotations", label: "单词注解" },
  { key: "grammarAnalysis", label: "语法分析" },
  { key: "cultureNotes", label: "文化背景" },
  { key: "usageScenarios", label: "使用场景" },
  { key: "relatedExamples", label: "相关例句" },
]

/** 首次实时生成的等待文案（缓存命中时一闪而过） */
export const LOADING_COPY = "首次生成讲解中，约 5–15 秒…"


/** 每日额度用尽后按钮的置灰 tooltip（原生 title，逐字产品口径） */
export const QUOTA_TOOLTIP = "今日讲解额度已用完"

/**
 * 缓存说明（面板内常驻小字）。超额扣钻后用户最容易问「凭什么还收费」，
 * 这句把「同一句所有人共享、只付一次」讲清 —— 也解释了为什么值得为它花钻石。
 */
export const CACHE_HINT_COPY = "同一句话的讲解全站共享缓存，重复查看不消耗当日次数"

/**
 * 「今日额度已用尽」是用户级、全日生效的状态，而面板按句用 key 重新挂载，
 * 所以标记放模块级单例：同一页面内所有句子共享，刷新页面后由下一次
 * 429 重新发现。跨天自动失效（按本地日期比对，不依赖服务端时间）。
 */
let quotaFlag = false
let quotaDayKey = ""

function dayKey(d = new Date()): string {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

/** 收到 429 + quota_exhausted 时调用，记录今日额度已用尽 */
export function markQuotaExhausted(): void {
  quotaFlag = true
  quotaDayKey = dayKey()
}

/** 按钮是否应置灰（默认按今天比对；测试可注入任意日期键） */
export function isQuotaExhausted(today = dayKey()): boolean {
  return quotaFlag && quotaDayKey === today
}
