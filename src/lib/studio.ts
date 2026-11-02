/**
 * 课程孵化间（AI 创课坊）—— 会员自助建课。
 *
 * 设计稿见 docs/incubator-design-2026-11.md。本文件只放**与界面无关的纯逻辑**：
 * 权限口径、文本归一化与哈希、AI 解析、发布前质量关卡。
 * 这样这些规则可以被 API 路由、脚本和单测共用一份，不会出现「前端放行、
 * 后端拦」这种最难查的分裂。
 *
 * 一条贯穿全文件的约定：**草稿不进正式内容表**。
 * 用户在孵化间里编辑的句子存在 `incubator_projects.sentences_json`，
 * 只有后台审核通过时才写 `courses / lessons / sentences`。
 * 理由：① 草稿质量不可控，混进主表后所有按 `is_published=1` 的查询都不安全；
 *     ② 审核驳回不该在正式表里留下垃圾；③ 素材版权未确认前，库里不该有它。
 */

import { createHash } from "node:crypto"
import { wordCount } from "@/lib/studio-review"
import { llmCall } from "@/lib/llm"

// 档位口径在 lib/studio-tier 里（客户端侧栏也要用，不能 import 这个服务端模块）
export { canUseStudio } from "@/lib/studio-tier"

/** 单次分析的字数与分片上限（与后台「教材解析」同口径，防一次请求打出上百次付费调用）。 */
/**
 * 版权声明的常量与校验**不在本文件**：这里 import 了 `node:crypto` 与 LLM，
 * 客户端组件（建项目表单）不能碰。权威实现在 `lib/studio-rights.ts`，
 * 这里只做服务端侧的重导出，让调用方不必记两个路径。
 */
export { wordCount } from "@/lib/studio-review"
export {
  STUDIO_RIGHTS_BASES,
  STUDIO_RIGHTS_LABELS,
  isStudioRightsBasis,
  validateStudioRights,
  type StudioRightsBasis,
} from "@/lib/studio-rights"

export const STUDIO_MAX_CHARS = 45_000
export const STUDIO_MAX_CHUNKS = 15
const CHUNK_CHARS = 3_000

/** 归一化：去 BOM、统一换行、把连续空行压成一个 —— 只影响哈希与分片，不改原文展示。 */
export function normalizeStudioText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** 文本指纹：同样的素材重复提交时直接复用上一份解析结果（省掉整轮 LLM 调用）。 */
export function studioTextHash(text: string): string {
  return createHash("sha256").update(normalizeStudioText(text), "utf8").digest("hex")
}

/** 按段落边界切分，尽量不把一句话切两半。 */
export function chunkStudioText(text: string, maxLen = CHUNK_CHARS): string[] {
  const chunks: string[] = []
  let start = 0
  const src = normalizeStudioText(text)
  while (start < src.length) {
    let end = start + maxLen
    if (end < src.length) {
      const lastBreak = src.lastIndexOf("\n", end)
      if (lastBreak > start + maxLen / 3) end = lastBreak
    }
    const piece = src.slice(start, end).trim()
    if (piece) chunks.push(piece)
    start = end
  }
  return chunks
}

export interface StudioWord {
  english: string
  chinese: string
  phonetic: string
  pos: string
}

export interface StudioSentence {
  english: string
  chinese: string
  difficulty: number
  words: StudioWord[]
}

/**
 * 解析提示词。
 *
 * 与后台「教材解析」用的是同一份口径（本文件是唯一事实源，admin 路由从这里 import），
 * 原因：孵化间产出的课最终要进同一个课程库、被同一套练习页消费 —— 两个入口
 * 用两套提示词，就会出现「后台建的课有 chunks、用户建的没有」这种不一致。
 *
 * `chunks` 刻意**不要**：练习页的「拼图模式」靠的是逐词切分（words）+ 语序，
 * 不读 chunks；而 chunks 会让输出体积翻倍、更容易触发截断。
 */
export const STUDIO_SYSTEM_PROMPT = `你是英语课程编辑。从用户提供的素材文本中提取适合中国学习者练习的英文句子（10-20 句，材料不足则按实际数量）。
返回纯 JSON 数组，每条格式：
{
  "english": "完整英文句子",
  "chinese": "准确中文翻译",
  "difficulty": 1,
  "words": [
    { "english": "单词", "chinese": "中文", "phonetic": "/音标/", "pos": "词性" }
  ]
}
规则：
- english 必须是素材里**真实出现**的句子，不许自己造句子、不许改写；
- words 按 english 的出现顺序逐词给出，标点不要单列成词；
- 词性取值：动词/名词/代词/形容词/副词/介词/连词/助动词/冠词/数词/感叹词；
- difficulty 取值 1（简单）2（中等）3（较难）；
- 只输出 JSON 数组，不要任何解释或 markdown 标记。`

/** 从 LLM 输出里抠出 JSON 数组（模型偶尔会套 ```json 围栏）。 */
export function extractStudioSentences(raw: string): StudioSentence[] {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/)
  const body = fenced ? fenced[1].trim() : raw.trim()
  const start = body.indexOf("[")
  const end = body.lastIndexOf("]")
  if (start < 0 || end <= start) throw new Error("AI 返回的格式无法解析")
  const parsed = JSON.parse(body.slice(start, end + 1)) as unknown
  if (!Array.isArray(parsed)) throw new Error("AI 返回的不是数组")

  const out: StudioSentence[] = []
  for (const item of parsed) {
    if (!item || typeof item !== "object") continue
    const row = item as Record<string, unknown>
    const english = String(row.english ?? "").trim()
    const chinese = String(row.chinese ?? "").trim()
    if (!english || !chinese) continue
    const words = Array.isArray(row.words)
      ? (row.words as unknown[]).flatMap((w) => {
          if (!w || typeof w !== "object") return []
          const word = w as Record<string, unknown>
          const e = String(word.english ?? "").trim()
          if (!e) return []
          return [
            {
              english: e,
              chinese: String(word.chinese ?? "").trim(),
              phonetic: String(word.phonetic ?? "").trim(),
              pos: String(word.pos ?? "").trim(),
            },
          ]
        })
      : []
    out.push({
      english,
      chinese,
      difficulty: Number(row.difficulty) || 1,
      words,
    })
  }
  if (out.length === 0) throw new Error("AI 没有解析出可用句子")
  return out
}

/**
 * 跑一遍 AI 解析。返回句子与调用次数（调用次数是计费与配额核算的依据）。
 *
 * 每个分片一次调用，与后台解析一致；不做并发 —— 素材通常只有几片，
 * 并发对总耗时帮助有限，却更容易触发上游限流。
 */
export async function parseStudioMaterial(
  text: string,
  opts: { feature?: string; userId?: string | null } = {},
): Promise<{ sentences: StudioSentence[]; llmCalls: number }> {
  const chunks = chunkStudioText(text)
  if (chunks.length === 0) throw new Error("没有可解析的文本")
  if (chunks.length > STUDIO_MAX_CHUNKS) {
    throw new Error(`文本过长，请拆分后分批导入（最多 ${STUDIO_MAX_CHUNKS} 片）`)
  }

  const all: StudioSentence[] = []
  let calls = 0
  for (const chunk of chunks) {
    const raw = await llmCall({
      systemPrompt: STUDIO_SYSTEM_PROMPT,
      userMessage: chunk,
      temperature: 0.2,
      feature: opts.feature ?? "studio_parse",
      userId: opts.userId ?? null,
    })
    calls += 1
    all.push(...extractStudioSentences(raw))
  }
  return { sentences: dedupeSentences(all), llmCalls: calls }
}

/** 同一个素材里常出现重复句（转写/复制粘贴），保留第一次出现。 */
export function dedupeSentences(list: StudioSentence[]): StudioSentence[] {
  const seen = new Set<string>()
  const out: StudioSentence[] = []
  for (const s of list) {
    const key = s.english.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(s)
  }
  return out
}

export interface StudioCheckItem {
  id: string
  label: string
  ok: boolean
  detail: string
}

/**
 * 发布前质量关卡（审核台与用户端共用同一份判定）。
 *
 * 阈值不是拍脑袋：`words` 覆盖率 95% 对应的是「官方课现在也有一批缺词」的实测，
 * 定 100% 会让几乎所有草稿都过不了；中文残留英文/英文残留中文必须为 0 ——
 * 那是 AI 漏译的典型症状，用户一眼就能看到。
 */
export function checkStudioDraft(sentences: StudioSentence[]): StudioCheckItem[] {
  const total = sentences.length
  const withWords = sentences.filter((s) => s.words.length > 0).length
  const missingPhonetic = sentences.reduce(
    (n, s) => n + s.words.filter((w) => !w.phonetic).length,
    0,
  )
  const totalWords = sentences.reduce((n, s) => n + s.words.length, 0)
  const cjk = /[\u4e00-\u9fa5]/
  const latin = /[a-zA-Z]/
  const cnWithEnglish = sentences.filter((s) => latin.test(s.chinese)).length
  const enWithChinese = sentences.filter((s) => cjk.test(s.english)).length
  const tooShort = sentences.filter((s) => wordCount(s.english) < 3).length
  const tooLong = sentences.filter((s) => wordCount(s.english) > 40).length

  return [
    {
      id: "count",
      label: "句子数量 ≥ 10",
      ok: total >= 10,
      detail: `当前 ${total} 句`,
    },
    {
      id: "words",
      label: "逐词标注覆盖率 ≥ 95%",
      ok: total > 0 && withWords / total >= 0.95,
      detail: `${withWords} / ${total} 句有词表`,
    },
    {
      id: "phonetic",
      label: "音标缺失 ≤ 5%",
      ok: totalWords === 0 ? false : missingPhonetic / totalWords <= 0.05,
      detail: `缺 ${missingPhonetic} / ${totalWords} 个词`,
    },
    {
      id: "leak",
      label: "中英文互串为 0",
      ok: cnWithEnglish === 0 && enWithChinese === 0,
      detail: `中文含英文 ${cnWithEnglish} 句，英文含中文 ${enWithChinese} 句`,
    },
    {
      id: "length",
      label: "句子长度 3–40 词",
      ok: tooShort === 0 && tooLong === 0,
      detail: `过短 ${tooShort} 句，过长 ${tooLong} 句`,
    },
  ]
}

/** 关卡是否全绿（只有全绿才允许提交审核）。 */
export function isStudioDraftReady(sentences: StudioSentence[]): boolean {
  return checkStudioDraft(sentences).every((c) => c.ok)
}
