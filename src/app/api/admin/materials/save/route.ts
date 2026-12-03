import { NextResponse } from "next/server"
import { and, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { lessons, sentences } from "@/lib/db/schema"
import { aliveLesson } from "@/lib/soft-delete"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { invalidateCachedCount, STATS_KEYS } from "@/lib/stats-cache"
import { checkAdminAiQuota } from "@/lib/admin-ai-quota"
import { queueKnowledgePreburn } from "@/lib/knowledge-preburn"

interface SentenceInput {
  english: string
  chinese: string
  difficulty?: number
  // phonetic 允许 { uk, us } 对象：导入的音标数据就是这个形态。
  // 收窄成 string 会诱使调用方 String(对象)，那是 "[object Object]" 事故的来源。
  words?: Array<{
    english: string
    chinese: string | null
    phonetic: string | { uk: string; us: string } | null
    pos: string
  }>
  chunks?: Array<{ order: number; text: string; chinese: string }>
}

export async function POST(request: Request) {
  try {
    const auth = await requireAdmin()
    if (auth instanceof NextResponse) return auth
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    let body: { lessonId?: string; sentences?: SentenceInput[] }
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: "请求体格式错误" }, { status: 400 })
    }

    const normalizedLessonId = body.lessonId?.trim() || null
    const items = body.sentences

    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: "sentences array required" }, { status: 400 })
    }

    let baseSortOrder = 0
    let lessonLabel = "未指定课时"

    if (normalizedLessonId) {
      const [lessonRow] = await db
        .select({ id: lessons.id, title: lessons.title })
        .from(lessons)
        .where(and(eq(lessons.id, normalizedLessonId), aliveLesson))
        .limit(1)

      if (!lessonRow) {
        return NextResponse.json({ error: "关联的课时不存在或已被删除" }, { status: 404 })
      }
      lessonLabel = `课时 ${lessonRow.title || normalizedLessonId}`

      const [maxRow] = await db
        .select({ maxSort: sql<number>`COALESCE(MAX(${sentences.sortOrder}), -1)` })
        .from(sentences)
        .where(eq(sentences.lessonId, normalizedLessonId))

      baseSortOrder = Number(maxRow?.maxSort ?? -1) + 1
    }

    const rows = items.map((s, idx) => ({
      english: s.english,
      chinese: s.chinese,
      difficulty: s.difficulty ?? 1,
      lessonId: normalizedLessonId,
      sortOrder: baseSortOrder + idx,
      wordsCount: s.english.trim().split(/\s+/).filter(Boolean).length,
      words: s.words ?? null,
      chunks: s.chunks ?? null,
    }))

    await db.insert(sentences).values(rows)
    // 批量导入会显著改变句子总数，立刻失效缓存，否则仪表盘与列表会长时间显示旧数
    await invalidateCachedCount(STATS_KEYS.totalSentences)

    // 教材→句子库的入口。**只记数量与目标课时，不记正文**（可能是几百句、上百 KB）：
    // 审计要回答的是"这批句子是谁导进来的、导到哪一课"，逐句内容在 sentences 表里。
    await logAdminAction(auth, {
      action: "import",
      targetType: "material",
      targetId: normalizedLessonId,
      targetLabel: lessonLabel,
      detail: { savedCount: rows.length, lessonId: normalizedLessonId, startSortOrder: baseSortOrder },
    }, request)

    // 讲解预烧：保存成功后把整批句子排进后台队列（fire-and-forget，见模块头注释）。
    // 配额超限只跳过预烧 —— 句子已保存成功，预烧是附赠加速，不能反过来把保存顶掉。
    const preburnQuota = checkAdminAiQuota("knowledge-preburn", auth.userId)
    if (preburnQuota.allowed) {
      queueKnowledgePreburn(rows.map((r) => r.english))
    } else {
      console.warn(`[knowledge-preburn] 配额超限，跳过本批预烧（${rows.length} 句）：`, preburnQuota.message)
    }

    return NextResponse.json({ data: { savedCount: rows.length } }, { status: 201 })
  } catch (err) {
    console.error("[admin/materials/save POST]", err)
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "保存失败" },
      { status: 500 },
    )
  }
}
