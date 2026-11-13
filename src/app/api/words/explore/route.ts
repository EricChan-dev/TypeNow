import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { wordDetailCache } from "@/lib/db/schema"
import { eq, sql } from "drizzle-orm"
import { lookupEcdict } from "@/lib/ecdict"
import { getWordImage } from "@/lib/word-images"
import { checkRateLimit } from "@/lib/rate-limit"
import { getSession } from "@/lib/auth/session"

/**
 * 「探索单词」——查词页空态给的一批随机词卡。
 *
 * 只从 `word_detail_cache` 里 ready 的行里抽：这批词**已经有 AI 详解**，
 * 用户点进去立刻能看到完整内容。随机抽那些没详解的词，点开是一片空白，
 * 探索区就变成了「点一个失望一个」。
 *
 * 不加 `ORDER BY RAND()` 的全表扫描顾虑：ready 行目前在千级，
 * 而且这个接口是用户手动触发（进页面一次 + 点一次「换一批」），
 * 有 10 次/分钟的限流兜着，不会成为热点。
 */

/** 一次给多少张卡（前端按 3 列网格铺，9 好排版） */
const DEFAULT_LIMIT = 9
const MAX_LIMIT = 12

export async function GET(request: Request) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const limit = checkRateLimit("words-explore-user", session.userId, 10, 60_000)
  if (!limit.allowed) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 })
  }

  const raw = Number(new URL(request.url).searchParams.get("limit") ?? DEFAULT_LIMIT)
  const take = Number.isFinite(raw) ? Math.min(MAX_LIMIT, Math.max(1, Math.trunc(raw))) : DEFAULT_LIMIT

  if (!db) return NextResponse.json({ words: [] })

  const rows = await db
    .select({ word: wordDetailCache.word })
    .from(wordDetailCache)
    .where(eq(wordDetailCache.status, "ready"))
    .orderBy(sql`RAND()`)
    .limit(take)

  const words = rows.map((row) => {
    const ec = lookupEcdict(row.word)
    return {
      word: row.word,
      phonetic: ec?.phonetic ?? null,
      /** 第一条中文释义，卡片上只放一行 */
      gloss: ec?.zh?.[0] ?? null,
      /** 考纲标签（中考/高考/四级…），没有就 null */
      tag: ec?.tagLabels?.[0] ?? null,
      rank: ec?.rank ?? null,
      /**
       * 词图（见 `lib/word-images`）。和查词接口同一个取值函数，一个词全站共用一张；
       * 没有就 null，前端不渲染占位块 —— 空灰块比没图更难看。
       */
      imageUrl: getWordImage(row.word),
    }
  })

  return NextResponse.json({ words })
}
