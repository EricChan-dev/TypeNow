import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { courses, lessons, sentences } from "@/lib/db/schema"
import { and, eq } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import { extractJson, llmCall } from "@/lib/llm"
import { checkRateLimit } from "@/lib/rate-limit"
import { normalizeComponentKey } from "@/lib/structured-answer"
import type { SentenceComponent } from "@/types"

/**
 * 单句「成分中文」懒生成：给复习屏的语法结构视图用。
 *
 * 为什么需要这个接口：`sentence_structure[].explanation` 是**语法解释**
 * （「这是名词短语，'An' 是不定冠词作定语…」），不是翻译；而用户要看的是
 * 每个成分翻成中文是什么。成分级的权威翻译库里没有，只能生成。
 *
 * 与 `/api/sentences/[id]/structure` 同一套策略（延迟生成 + 写回 JSON 列当
 * 缓存 + 进程内 in-flight 去重）：
 *   · **首次被查看时**调一次模型，结果写进 `sentence_structure[i].translation`；
 *   · 之后所有用户/所有设备命中缓存，零成本。
 * `sentence_structure` 是 JSON 列，加 `translation` **不需要 DDL** —— 这正是
 * 选这条路而不是加表/加列的原因（本仓没有迁移执行器，线上 DDL 要手工跑）。
 *
 * 失败语义：模型挂了 / 输出对不上 / 没配 key → 返回库里已有的部分
 * （可能为空对象），不写回，下次进入自然重试。前端的拼装兜底（chunks/words）
 * 已经能覆盖 94% 的成分，所以这里失败只是「少数长短语退化成语法说明」。
 */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await getSession()
    if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    /** 限流口径同查词：40 次/分钟远高于人手翻句速度，又能挡住脚本刷模型。 */
    const limit = checkRateLimit("structure-zh-user", session.userId, 40, 60_000)
    if (!limit.allowed) {
      return NextResponse.json({ error: "请求过于频繁，请稍后再试" }, { status: 429 })
    }

    const { id } = await params
    const [row] = await db
      .select({
        id: sentences.id,
        english: sentences.english,
        chinese: sentences.chinese,
        structure: sentences.sentenceStructure,
        chunks: sentences.chunks,
      })
      .from(sentences)
      .innerJoin(lessons, eq(sentences.lessonId, lessons.id))
      .innerJoin(courses, eq(lessons.courseId, courses.id))
      .where(
        and(eq(sentences.id, id), eq(courses.isPublished, 1), aliveCourse, aliveLesson, aliveSentence),
      )
      .limit(1)
    if (!row) return NextResponse.json({ error: "句子不存在或未发布" }, { status: 404 })

    const components = Array.isArray(row.structure) ? row.structure : []
    if (components.length === 0) return NextResponse.json({ translations: {} })

    const existing = collectTranslations(components)
    if (Object.keys(existing).length === components.length) {
      // 全都有：不调模型
      return NextResponse.json({ translations: existing, cached: true })
    }

    const generated = await fillOnce(db, { ...row, structure: components }, session.userId)
    return NextResponse.json({
      translations: { ...existing, ...(generated ?? {}) },
      cached: generated === null,
    })
  } catch (e) {
    console.error("[sentences/[id]/structure-translations POST]", e)
    return NextResponse.json({ error: "server_error" }, { status: 500 })
  }
}

type ComponentRow = {
  id: string
  english: string
  chinese: string
  structure: SentenceComponent[]
  chunks: unknown
}

/** 把库里已有的 `translation` 收集成 `{ 归一化成分文本: 中文 }`。 */
function collectTranslations(components: SentenceComponent[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const c of components) {
    const key = normalizeComponentKey(c?.text)
    const zh = (c?.translation ?? "").trim()
    if (key && zh) out[key] = zh
  }
  return out
}

/**
 * 取 `chunks[].chinese` 里与成分文本一致的那几条，作为给模型的参考答案。
 *
 * 有它的好处：短语级翻译本来就是人写的（「这条黄色的连衣裙」），模型看到后
 * 只需按成分边界重组，不会把 `or that white one` 翻成「或者那个白色的」这种
 * 逐词拼接腔。只带前 12 条，避免 prompt 过长。
 */
function chunkHints(chunks: unknown): string {
  if (!Array.isArray(chunks)) return ""
  const seen = new Set<string>()
  const lines: string[] = []
  for (const raw of chunks) {
    const rec = (raw ?? {}) as { text?: unknown; chinese?: unknown }
    const text = String(rec.text ?? "").trim()
    const zh = String(rec.chinese ?? "").trim()
    if (!text || !zh) continue
    if (seen.has(text)) continue
    seen.add(text)
    lines.push(`- ${text} = ${zh}`)
    if (lines.length >= 12) break
  }
  return lines.join("\n")
}

/** 每个成分一行：`1. 主语｜Do you want`。下标从 1 开始是为了给模型一个好数的序号。 */
function componentLines(components: SentenceComponent[]): string {
  return components
    .map((c, i) => {
      const role = (c?.role ?? "").trim() || "成分"
      const text = (c?.text ?? "").trim()
      return `${i + 1}. ${role}｜${text}`
    })
    .join("\n")
}

/** 解析模型输出：只认「长度与成分数完全一致」的字符串数组。 */
function parseTranslations(raw: string, count: number): string[] | null {
  try {
    const parsed = JSON.parse(extractJson(raw)) as { translations?: unknown }
    const list = parsed?.translations
    if (!Array.isArray(list) || list.length !== count) return null
    const out: string[] = []
    for (const item of list) {
      if (typeof item !== "string") return null
      const zh = item.replace(/\s+/g, " ").trim()
      if (!zh) return null
      // 冒号/引号打头一律去掉：模型偶尔会把「：」或引号一起吐出来
      out.push(zh.replace(/^["'“”「」：:]+|["'“”「」]+$/g, "").trim())
    }
    return out
  } catch {
    return null
  }
}

const fillInFlight = new Map<string, Promise<Record<string, string> | null>>()

function fillOnce(
  dbo: NonNullable<typeof db>,
  row: ComponentRow,
  userId: string,
): Promise<Record<string, string> | null> {
  const p = fillInFlight.get(row.id)
  if (p) return p
  const task = fillTranslations(dbo, row, userId).finally(() => fillInFlight.delete(row.id))
  fillInFlight.set(row.id, task)
  return task
}

/**
 * 生成缺失的成分中文并写回 `sentence_structure`。
 *
 * 只补**缺的那几个**：已有 `translation` 的成分原样保留，避免模型把已经
 * 看过/校对过的翻译又改一遍（同一条句子第二次生成结果可能不同，会闪）。
 */
async function fillTranslations(
  dbo: NonNullable<typeof db>,
  row: ComponentRow,
  userId: string,
): Promise<Record<string, string> | null> {
  const components = row.structure
  const missing: number[] = []
  components.forEach((c, i) => {
    if (!(c?.translation ?? "").trim()) missing.push(i)
  })
  if (missing.length === 0) return collectTranslations(components)

  const hints = chunkHints(row.chunks)
  const systemPrompt = `你是英汉词典的例句翻译助手。下面是一句英文、它的中文翻译，以及按语法成分切好的片段（中文成分名｜英文原文）。
请给**每个**成分一个简短、地道的简体中文翻译。

要求：
- 每条不超过 20 个字，只要翻译，不要解释语法，不要加引号、不要加序号；
- 词性词（is / the / to）按该成分在句中的实际作用翻，不要生硬对译；
- 只返回纯 JSON，不要 markdown：{"translations":["第一条","第二条"]}
- 数组长度必须等于成分个数（${components.length}），顺序与给定成分一致。`

  const userMessage = [
    `英文：${row.english}`,
    `中文：${row.chinese}`,
    `成分：\n${componentLines(components)}`,
    hints ? `参考短语翻译（可直接复用）：\n${hints}` : "",
    `请返回 ${components.length} 条翻译的 JSON。`,
  ]
    .filter(Boolean)
    .join("\n\n")

  let raw: string
  try {
    raw = await llmCall({
      systemPrompt,
      userMessage,
      // 翻译要稳定：同一条句子两次请求不该给出两种说法
      temperature: 0.2,
      feature: "structure-translations",
      userId,
    })
  } catch (e) {
    console.error(
      "[structure-translations] llmCall failed:",
      e instanceof Error ? e.message.slice(0, 200) : e,
    )
    return null
  }

  const list = parseTranslations(raw, components.length)
  if (!list) return null

  const next: SentenceComponent[] = components.map((c, i) => {
    if ((c?.translation ?? "").trim()) return c
    return { ...c, translation: list[i] }
  })

  try {
    await dbo.update(sentences).set({ sentenceStructure: next }).where(eq(sentences.id, row.id))
  } catch (e) {
    // 写回失败不影响本次返回 —— 前端已经能拿到结果，只是下次还要再生成一遍
    console.error("[structure-translations] write back failed:", e)
  }

  return collectTranslations(next)
}
