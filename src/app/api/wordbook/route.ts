import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { wordbookItems, wordDictionaryCache } from "@/lib/db/schema"
import { and, desc, eq, sql } from "drizzle-orm"
import { readAiChinese } from "@/lib/dict-chinese"
import { mergeChineseGlosses } from "@/lib/dict-display"

export async function GET(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const page = Math.max(1, Number(request.nextUrl.searchParams.get("page") ?? "1"))
  const size = Math.min(100, Math.max(1, Number(request.nextUrl.searchParams.get("size") ?? "50")))
  const offset = (page - 1) * size

  const rows = await db
    .select({
      id: wordbookItems.id,
      word: wordbookItems.word,
      sourceSentenceId: wordbookItems.sourceSentenceId,
      addedAt: wordbookItems.createdAt,
      phonetic: wordDictionaryCache.phonetic,
      phoneticUk: wordDictionaryCache.phoneticUk,
      translations: wordDictionaryCache.translations,
      // AI 补的中文（词典查词时回填，见 lib/dict-chinese）。单独取出来再合并 ——
      // 只读 translations 会让「词典卡上有中文、单词本里没有」，
      // 因为不少常用词在上游一条中文都没有（实测 `you` 就是）。
      webTranslations: wordDictionaryCache.webTranslations,
      pos: wordDictionaryCache.pos,
      synonyms: wordDictionaryCache.synonyms,
      examples: wordDictionaryCache.examples,
    })
    .from(wordbookItems)
    .leftJoin(wordDictionaryCache, eq(wordDictionaryCache.word, wordbookItems.word))
    .where(eq(wordbookItems.userId, session.userId))
    .orderBy(desc(wordbookItems.createdAt))
    .limit(size)
    .offset(offset)

  /*
    合并口径与词典卡/悬浮卡/词典页统一走 `mergeChineseGlosses`（AI 在前、上游在后、
    去重）。单词本一屏能有几十行，限 8 条：再多也只是一屏里的噪声。
  */
  const items = rows.map((row) => {
    const merged = mergeChineseGlosses(
      row.translations as string[] | null,
      readAiChinese(row.webTranslations),
      8,
    )
    const { webTranslations: _drop, ...rest } = row
    void _drop
    return { ...rest, translations: merged.length > 0 ? merged : null }
  })

  const [{ total }] = await db
    .select({ total: sql<number>`COUNT(*)` })
    .from(wordbookItems)
    .where(eq(wordbookItems.userId, session.userId))

  return NextResponse.json({ items, total: Number(total ?? 0), page, size })
}

export async function POST(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const body = await request.json().catch(() => ({})) as { word?: string; sourceSentenceId?: string }
  const word = (body.word ?? "").trim().toLowerCase()
  if (!word || word.length > 64) {
    return NextResponse.json({ error: "invalid_word" }, { status: 400 })
  }

  await db
    .insert(wordbookItems)
    .values({
      userId: session.userId,
      word,
      sourceSentenceId: body.sourceSentenceId ?? null,
    })
    .onDuplicateKeyUpdate({ set: { sourceSentenceId: body.sourceSentenceId ?? null } })

  return NextResponse.json({ ok: true, word })
}

export async function DELETE(request: NextRequest) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const word = (request.nextUrl.searchParams.get("word") ?? "").trim().toLowerCase()
  if (!word) return NextResponse.json({ error: "invalid_word" }, { status: 400 })

  await db
    .delete(wordbookItems)
    .where(and(eq(wordbookItems.userId, session.userId), eq(wordbookItems.word, word)))

  return NextResponse.json({ ok: true })
}
