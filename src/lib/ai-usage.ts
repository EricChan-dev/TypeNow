/**
 * AI 用量落库（写侧）—— 成本看板的数据入口。
 *
 * 与读侧拆开：lib/ai-cost.ts 是纯共享定义（client 组件也引用），本文件
 * 碰 db，只能被服务端代码 import。
 *
 * 设计要点：
 *   · **fire-and-forget**：埋点绝不能拖慢或弄挂业务调用 —— insert 失败只
 *     console.error，不向上抛。少记一行日志的代价远小于一次对话失败。
 *   · **feature 缺省就不记**：llmCall 的调用方没标 feature 时（理论不该有）
 *     记进去只会污染看板分组，宁可漏记。
 *   · db 不可用（pool 未初始化）直接跳过 —— 与 logChat 同样的防御。
 */

import { db } from "@/lib/db"
import { aiUsageLog } from "@/lib/db/schema"

export interface AiUsageEntry {
  feature: string
  userId?: string | null
  model: string
  promptTokens?: number
  completionTokens?: number
  cacheHitTokens?: number
  ok?: boolean
  errorMessage?: string | null
  latencyMs?: number | null
}

export function recordAiUsage(entry: AiUsageEntry): void {
  if (!db || !entry.feature) return
  const latency = entry.latencyMs ?? null
  const errorMessage = entry.errorMessage ? String(entry.errorMessage).slice(0, 255) : null
  void db
    .insert(aiUsageLog)
    .values({
      // id 是 varchar(36) 主键、无数据库默认值，必须应用侧生成
      // （与 ai_chat_logs 的 logChat 同一做法），否则 insert 报
      // "Field 'id' doesn't have a default value"。
      id: crypto.randomUUID(),
      feature: entry.feature,
      userId: entry.userId ?? null,
      model: entry.model.slice(0, 64),
      promptTokens: entry.promptTokens ?? 0,
      completionTokens: entry.completionTokens ?? 0,
      cacheHitTokens: entry.cacheHitTokens ?? 0,
      ok: entry.ok === false ? 0 : 1,
      errorMessage,
      latencyMs: latency === null ? null : Math.min(Math.round(latency), 2_147_483_647),
    })
    .catch((e: unknown) => {
      console.error("[ai-usage] 用量记录失败（不影响业务）:", entry.feature, e)
    })
}

/**
 * 从 OpenAI 兼容响应里取 usage。自定义路由（CUSTOM_LLM_*）理论上也回
 * OpenAI 形状，但拿不到时静默按 0 计 —— 失败行已经有 ok/error_message，
 * 不需要再靠抛错表达"usage 缺失"。
 */
export interface LlmUsage {
  prompt_tokens?: number
  completion_tokens?: number
  prompt_cache_hit_tokens?: number
}

export function extractLlmUsage(data: unknown): LlmUsage | null {
  if (typeof data !== "object" || data === null) return null
  const usage = (data as { usage?: unknown }).usage
  if (typeof usage !== "object" || usage === null) return null
  return usage as LlmUsage
}
