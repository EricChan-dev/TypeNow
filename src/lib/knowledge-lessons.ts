/**
 * 知识库文章的读取层 —— 公开页与公开 API 共用一份查询口径。
 *
 * 两条铁律在这里落地：
 *   · 只读 status='published'（草稿是给 admin 看的，公开页不能透出）；
 *   · content 必须通过 validateKnowledgeContent，历史脏数据直接跳过
 *     （宁缺勿烂：渲染半截正文比少一篇文章更伤）。
 */
import { and, asc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { knowledgeLessons } from "@/lib/db/schema"
import { validateKnowledgeContent, type KnowledgeSection } from "@/lib/knowledge-content"
import { DB_CHANNELS, DB_CHANNEL_KEYS, isDbChannel } from "@/lib/knowledge-channels"

export interface LessonListItem {
  slug: string
  title: string
  summary: string | null
  tags: string[]
  minutes: number
  sortOrder: number
  updatedAt: string
}

export interface LessonDetail extends LessonListItem {
  channelKey: string
  sections: KnowledgeSection[]
}

const normTags = (tags: string[] | null): string[] =>
  Array.isArray(tags) ? tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0) : []

function toListItem(row: typeof knowledgeLessons.$inferSelect): LessonListItem {
  return {
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    tags: normTags(row.tags),
    minutes: row.minutes,
    sortOrder: row.sortOrder,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
  }
}

/** 某频道已发布且内容合法的文章列表（按 sortOrder、id 稳定排序）。 */
export async function listPublishedLessons(channel: string): Promise<LessonListItem[]> {
  if (!db || !isDbChannel(channel)) return []
  const rows = await db
    .select()
    .from(knowledgeLessons)
    .where(and(eq(knowledgeLessons.channelKey, channel), eq(knowledgeLessons.status, "published")))
    .orderBy(asc(knowledgeLessons.sortOrder), asc(knowledgeLessons.id))

  return rows.filter((r) => validateKnowledgeContent(r.content).ok).map(toListItem)
}

/** 单篇文章（含正文）。校验不通过视为不存在。 */
export async function getPublishedLesson(
  channel: string,
  slug: string
): Promise<LessonDetail | null> {
  if (!db || !isDbChannel(channel)) return null
  const [row] = await db
    .select()
    .from(knowledgeLessons)
    .where(
      and(
        eq(knowledgeLessons.channelKey, channel),
        eq(knowledgeLessons.slug, slug),
        eq(knowledgeLessons.status, "published")
      )
    )
    .limit(1)
  if (!row) return null
  const parsed = validateKnowledgeContent(row.content)
  if (!parsed.ok) return null
  return { ...toListItem(row), channelKey: row.channelKey, sections: parsed.sections }
}

/** 同频道的上一篇/下一篇（阅读页底部导航）。 */
export async function getLessonNeighbors(
  channel: string,
  slug: string
): Promise<{ prev: { slug: string; title: string } | null; next: { slug: string; title: string } | null }> {
  const list = await listPublishedLessons(channel)
  const i = list.findIndex((l) => l.slug === slug)
  if (i < 0) return { prev: null, next: null }
  return {
    prev: i > 0 ? { slug: list[i - 1].slug, title: list[i - 1].title } : null,
    next: i < list.length - 1 ? { slug: list[i + 1].slug, title: list[i + 1].title } : null,
  }
}

/** hub 卡片上的「N 篇」：一次查回四个落库频道的已发布篇数。 */
export async function countPublishedByChannel(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  for (const key of DB_CHANNEL_KEYS) counts[key] = 0
  if (!db) return counts

  const rows = await db
    .select({ channelKey: knowledgeLessons.channelKey, status: knowledgeLessons.status })
    .from(knowledgeLessons)
    .where(eq(knowledgeLessons.status, "published"))

  for (const r of rows) {
    if (r.channelKey in counts) counts[r.channelKey] += 1
  }
  return counts
}

/** 频道页头用的频道元数据（不存在的 key 返回 undefined）。 */
export function channelMeta(key: string) {
  return DB_CHANNELS.find((c) => c.key === key)
}
