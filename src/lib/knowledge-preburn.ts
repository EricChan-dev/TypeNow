/**
 * 讲解预烧执行器：建课保存时把新句子排进后台队列，抢先调 LLM 生成讲解，
 * 写入 sentence_knowledge（与用户首访解析 /api/knowledge/analyze 同一张缓存表、
 * 同一个键 sha256(english.trim())，用户首访直接命中，不再现等 LLM）。
 *
 * 为什么是"队列"而不是 await：导入一批可能上百句，逐句 LLM 要几分钟，
 * 保存请求不能陪着等 —— fire-and-forget，失败只记日志，绝不影响已保存的句子。
 *
 * 为什么串行而不是并发：同一进程内 promise 链逐句跑，把对 LLM 的瞬时压力压到
 * 最低；真正的大批量（存量几十万句）交给 scripts/preburn-knowledge.ts（服务器上
 * 跑、有并发池、有降级链）。
 *
 * 配额：挂载点先过 checkAdminAiQuota("knowledge-preburn")（30 次/10 分钟，计保存
 * 动作数，超限只跳过预烧不 429），这里不再检查。
 */
import { createHash } from "crypto"
import { inArray } from "drizzle-orm"
import { db } from "@/lib/db"
import { sentenceKnowledge } from "@/lib/db/schema"
import { analyzeSentence } from "@/lib/llm"

/** 与 /api/knowledge/analyze、管理端 analyze 路由同一个哈希口径。 */
export function sentenceKnowledgeHash(english: string): string {
  return createHash("sha256").update(english.trim()).digest("hex")
}

/** trim 去空、丢弃空串与非字符串值（null/undefined/数字/对象等）、按 trim 后文本去重，保持首次出现顺序。 */
export function dedupeForPreburn(texts: Array<string | null | undefined>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const t of texts) {
    // 非字符串真值（未校验的请求体可能给数字/对象）也直接丢弃：
    // (t ?? "").trim() 会在它们身上抛 TypeError，炸掉整批预烧
    const trimmed = typeof t === "string" ? t.trim() : ""
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    out.push(trimmed)
  }
  return out
}

/** key 缺失整体跳过（与 llmCall 的开关对齐：DeepSeek key 或自定义端点三件套）。 */
function llmConfigured(): boolean {
  return Boolean(
    process.env.DEEPSEEK_API_KEY ||
      (process.env.CUSTOM_LLM_BASE_URL &&
        process.env.CUSTOM_LLM_API_KEY &&
        process.env.CUSTOM_LLM_MODEL)
  )
}

// 进程内串行链：多次调用排队执行；前一批失败被 catch 兜住，链条不断。
let queue: Promise<void> = Promise.resolve()

/** 排入一批句子做讲解预烧。fire-and-forget：不返回 promise，失败只记日志。 */
export function queueKnowledgePreburn(texts: Array<string | null | undefined>): void {
  const list = dedupeForPreburn(texts)
  if (!list.length || !db || !llmConfigured()) return
  queue = queue
    .then(() => preburnBatch(list))
    .catch((e) => console.error("[knowledge-preburn] 批次失败（不影响已保存的句子）:", e))
}

async function preburnBatch(list: string[]): Promise<void> {
  if (!db) return
  // 先查缓存跳过已有讲解 —— analyzeSentence 不便宜，重复导入时直接复用
  const hashes = list.map(sentenceKnowledgeHash)
  const existing = await db
    .select({ sentenceHash: sentenceKnowledge.sentenceHash })
    .from(sentenceKnowledge)
    .where(inArray(sentenceKnowledge.sentenceHash, hashes))
  const have = new Set(existing.map((r) => r.sentenceHash))

  for (const text of list) {
    if (have.has(sentenceKnowledgeHash(text))) continue
    const analysis = await analyzeSentence(text, { feature: "preburn-knowledge" })
    if (!analysis) continue // analyzeSentence 失败已 console.error，这里静默跳过
    await db
      .insert(sentenceKnowledge)
      .values({ sentenceHash: sentenceKnowledgeHash(text), sentenceText: text, data: analysis })
      .onDuplicateKeyUpdate({ set: { data: analysis } })
  }
}
