/**
 * AI 成本看板的**纯**共享定义：feature 中文名、DeepSeek 价目、成本估算。
 *
 * 为什么单独一个文件且不碰 db：看板页（client 组件）要用 FEATURE_LABELS 和
 * 价目做展示与估算，服务端聚合接口要用同一份——放一处才不会出现
 * "页面上的功能中文名与库里的 key 对不上"。写库逻辑在 lib/ai-usage.ts。
 */

/**
 * feature key → 后台展示名。key 是稳定值（落在 ai_usage_log.feature，
 * 改名需要迁移数据），中文名随便改。
 */
export const FEATURE_LABELS: Record<string, string> = {
  "ai-chat": "AI 私教对话",
  "sentence-analyze": "句子讲解（用户首访）",
  "sentence-analyze-admin": "句子讲解（管理端预览）",
  "preburn-knowledge": "句子讲解（预烧脚本）",
  "course-intro": "课程 AI 导学",
  "lesson-insight": "课节 AI 洞察",
  "lesson-words-fill": "课节词汇/短语懒生成",
  "lesson-structure-fill": "课节句子语法解析懒生成",
  studio_parse: "投稿课程文档解析",
  studio_repair: "投稿课程 AI 修复",
  "ai-talk-turn": "AI 口语对练（单轮）",
  "ai-talk-summary": "AI 口语对练总结",
  "structure-translations": "句子结构双语解析",
  "word-details": "词汇详情 AI 生成",
  wechat_kf: "微信客服 AI 自动回复",
  admin_material_analyze: "教材导入 AI 拆句（后台）",
  admin_course_generate: "AI 一键建课（后台）",
  admin_sentence_split: "句子意群拆分（后台）",
  admin_extract_sentences: "文本批量抽句（后台）",
  partner_livebot: "合伙人抖音直播助播",
}

export function featureLabel(key: string): string {
  return FEATURE_LABELS[key] ?? key
}

/**
 * DeepSeek 价目，单位：元 / 百万 tokens。
 *
 * 取的是**高峰时段价**（北京时间周一至五 9-12、14-18 点），空闲时段为其一半：
 * 看板按上限估，实际账单只会比这低 —— 成本估算宁可高估也不能低估。
 * 未按空闲/高峰分时计价：调用行只存了 created_at，分时口径会让估算逻辑
 * 复杂一倍，而上下误差就是一倍以内，不值得。
 *
 * 来源：https://api-docs.deepseek.com/zh-cn/quick_start/pricing（2026-10-19 核对）。
 * 官方明确"价格可能变动"，调价时改这张表即可，估算随查询即时生效。
 */
export const DEEPSEEK_PRICING: Record<
  string,
  { inputCacheMiss: number; inputCacheHit: number; output: number }
> = {
  "deepseek-flash": { inputCacheMiss: 2, inputCacheHit: 0.04, output: 8 },
  "deepseek-v4-pro": { inputCacheMiss: 9, inputCacheHit: 0.3, output: 27 },
}

/**
 * 运行时模型名 → 价目表 key。
 *
 * 价目表的 key 是**商品目录名**（deepseek-flash / deepseek-v4-pro），
 * 而埋点记录的 model 是**响应里实际服务的模型 id** —— 自定义路由回的
 * 是 "deepseek-v4.1-flash"（V4.1-Flash-1017 就是 deepseek-flash 的服务端
 * 型号，价目页原文）。不归一化的话，真实计费的自定义调用会被误标
 * 「未计价 · 0 元」，看板总成本严重失真。
 */
export function priceKeyFor(model: string): string | null {
  if (model in DEEPSEEK_PRICING) return model
  const m = model.toLowerCase()
  if (m.includes("flash")) return "deepseek-flash"
  if (m.includes("v4-pro")) return "deepseek-v4-pro"
  return null
}

/** 未定价模型（自定义路由）按 0 元计：看板会单独标出，不冒充有价。 */
export function modelPrice(model: string) {
  const key = priceKeyFor(model)
  return key ? DEEPSEEK_PRICING[key] : null
}

/**
 * 单次调用成本（元）。prompt_tokens 含缓存命中部分，未命中 = prompt - cache_hit。
 * 价格表是"元/百万 tokens"，所以除以 1e6。
 */
export function estimateCallCostYuan(
  model: string,
  promptTokens: number,
  completionTokens: number,
  cacheHitTokens: number,
): number {
  const p = modelPrice(model)
  if (!p) return 0
  const miss = Math.max(0, promptTokens - cacheHitTokens)
  return (
    (cacheHitTokens * p.inputCacheHit + miss * p.inputCacheMiss + completionTokens * p.output) / 1e6
  )
}

/** /api/admin/ai-cost 的返回体形状（服务端与页面共用）。 */
export interface AiCostByFeature {
  feature: string
  calls: number
  errors: number
  promptTokens: number
  completionTokens: number
  cacheHitTokens: number
  costYuan: number
  avgLatencyMs: number | null
}

export interface AiCostByDay {
  day: string // YYYY-MM-DD（上海日历日）
  calls: number
  promptTokens: number
  completionTokens: number
}

export interface AiCostByModel {
  model: string
  calls: number
  promptTokens: number
  completionTokens: number
  costYuan: number
  priced: boolean
}

export interface AiCostResponse {
  totals: {
    calls: number
    errors: number
    promptTokens: number
    completionTokens: number
    cacheHitTokens: number
    costYuan: number
    avgLatencyMs: number | null
  }
  byFeature: AiCostByFeature[]
  byDay: AiCostByDay[]
  byModel: AiCostByModel[]
}
