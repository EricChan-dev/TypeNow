import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { courses, lessons, sentences } from "@/lib/db/schema"
import { and, eq } from "drizzle-orm"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import { buildStructurePrompt, validateStructure } from "@/lib/lesson-fill"
import { dictationTokens } from "@/lib/dictation-tokens"
import { llmCall } from "@/lib/llm"
import { withAiQuota } from "@/lib/ai-quota"
import type { SentenceComponent } from "@/types"

/** 模块级 db 可空（未配置 DB 时为 null）；POST 里的判空收窄后传给下面各助手。 */
type StructureDb = NonNullable<typeof db>

/**
 * 单句语法解析（sentence_structure）懒生成：练习路径逐句按需。
 *
 * 策略与 /api/lessons/[id]/insight 的 words/chunks 懒生成同源（决议 m01554，
 * 延迟分析见会话 m01741）：**首次被使用时实时生成，写回 sentences 列当缓存，
 * 后续用户零成本命中**。单句 ~250-350 tokens（老数据 18 万句均值 733 字节），
 * ~2.5-3.5s，不阻塞出题——前端发完请求即继续，拿到结果就地补渲染。
 *
 * 结构数据只有练习页消费（buildStructuredAnswer：看答案浮层 + 复习屏），
 * 所以挂在练习路径，而不是详情页的 insight。
 *
 * 失败语义：LLM 失败 / 输出全被校验剔除 → 返回 { structure: null }（前端沿用
 * 「本句暂无语法解析」空态），DB 保持 NULL，下次进入自然重试；句子没有可分词
 * （纯标点/空句）→ 写空数组 [] 标记「已处理」，读侧对空数组同样渲染空态，
 * 但不再反复重试。
 */
async function handlePost(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
  session: { userId: string },
) {
  try {
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    const { id } = await params
    // 与 insight 同一道门：句子活着，且属于已发布课程的活课节
    const [row] = await db
      .select({
        id: sentences.id,
        english: sentences.english,
        chinese: sentences.chinese,
        structure: sentences.sentenceStructure,
      })
      .from(sentences)
      .innerJoin(lessons, eq(sentences.lessonId, lessons.id))
      .innerJoin(courses, eq(lessons.courseId, courses.id))
      .where(and(eq(sentences.id, id), eq(courses.isPublished, 1), aliveCourse, aliveLesson, aliveSentence))
      .limit(1)
    if (!row) return NextResponse.json({ error: "句子不存在或未发布" }, { status: 404 })

    // 缓存命中：已有解析直接返回（0 成本）
    if (row.structure && row.structure.length > 0) {
      return NextResponse.json({ structure: row.structure })
    }

    const structure = await fillOnce(db, row, session.userId)
    return NextResponse.json({ structure })
  } catch (e) {
    console.error("[sentences/[id]/structure POST]", e)
    return NextResponse.json({ error: "server_error" }, { status: 500 })
  }
}

/**
 * 登录 + 配额在包装器里做（见 lib/ai-quota）。
 * 这个接口会调模型，且可以按句子 id 逐条触发 —— 不设额度就等于开放了一台
 * 「免费批量补数机器人」（人工跑同样的量要 11 小时 / ¥500–850）。
 */
export const POST = withAiQuota<{ id: string }>("sentence-structure", handlePost)

type StructureRow = {
  id: string
  english: string
  chinese: string
  structure: SentenceComponent[] | null
}

/**
 * 生成并写回单句语法解析。返回 null 表示本次没生成出来（句子保持 NULL）。
 * 同句并发用进程内 in-flight Map 去重；跨进程并发最多各调一次，写回内容
 * 同构、互相覆盖无害。
 */
async function fillSentenceStructure(
  dbo: StructureDb,
  row: StructureRow,
  userId: string,
): Promise<SentenceComponent[] | null> {
  const tokens = dictationTokens(row.english)
  if (tokens.length === 0) {
    // 没有可分词（纯标点/空句）——永远生成不出来，写空数组标记「已处理」，
    // 读侧 buildStructuredAnswer 对空数组渲染同样的空态，但不再反复重试。
    await dbo.update(sentences).set({ sentenceStructure: [] }).where(eq(sentences.id, row.id))
    return null
  }

  const prompt = buildStructurePrompt(row.english, row.chinese, tokens)
  let raw: string
  try {
    raw = await llmCall({
      systemPrompt: prompt.systemPrompt,
      userMessage: prompt.userMessage,
      // 成分切分要稳定，analyze-structure.ts 同档温度
      temperature: 0.2,
      feature: "lesson-structure-fill",
      userId,
    })
  } catch (e) {
    console.error(
      "[sentences/[id]/structure fill] llmCall failed:",
      e instanceof Error ? e.message.slice(0, 200) : e,
    )
    return null
  }

  const components = validateStructure(raw, tokens)
  if (!components) return null
  await dbo.update(sentences).set({ sentenceStructure: components }).where(eq(sentences.id, row.id))
  return components
}

const fillInFlight = new Map<string, Promise<SentenceComponent[] | null>>()

function fillOnce(dbo: StructureDb, row: StructureRow, userId: string): Promise<SentenceComponent[] | null> {
  const p = fillInFlight.get(row.id)
  if (p) return p
  const task = fillSentenceStructure(dbo, row, userId).finally(() => {
    fillInFlight.delete(row.id)
  })
  fillInFlight.set(row.id, task)
  return task
}
