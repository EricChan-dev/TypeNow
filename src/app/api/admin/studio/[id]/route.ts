import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { incubatorProjects, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { checkStudioDraft, type StudioSentence } from "@/lib/studio"
import { chineseHasLeakedEnglish, wordCount } from "@/lib/studio-review"
import {
  defaultLessonDrafts,
  lessonRanges,
  normalizeLessonDrafts,
} from "@/lib/studio-lessons"

/**
 * 后台「课程审核」：看一份草稿的完整内容。
 *
 * 为什么单独开一个详情接口、而不是把正文塞进列表：
 *   ① 列表最多 200 行，每行带几百句正文，一次点开就是几十 MB；
 *   ② 审核动作只发生在"你看过之后"，所以读取必须是按需的、可重复的（不改任何状态）。
 *
 * 返回的三块正好对应审核员的三个判断：
 *   - `checks`  质量关卡（和用户端提交时同一份判定，不另写一套）；
 *   - `lessons` 上架后会切成几个课时、每个课时多少句（老项目按 20 句默认切）；
 *   - `sentences` 逐句中英对照 + 逐句问题标记（中英互串 / 过短 / 过长）。
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** 单句问题标记：审核员要能直接定位到"哪一句不对"，而不是只知道"有 3 句不对"。 */
function sentenceFlags(s: StudioSentence): string[] {
  const flags: string[] = []
  if (chineseHasLeakedEnglish(s.chinese)) flags.push("中文含英文")
  if (/[\u4e00-\u9fa5]/.test(s.english)) flags.push("英文含中文")
  const words = wordCount(s.english)
  if (words < 3) flags.push("过短")
  if (words > 40) flags.push("过长")
  if (!s.words || s.words.length === 0) flags.push("缺词表")
  return flags
}

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await ctx.params
  const [row] = await db
    .select({
      project: incubatorProjects,
      ownerName: users.name,
      ownerPhone: users.phone,
    })
    .from(incubatorProjects)
    .leftJoin(users, eq(users.id, incubatorProjects.ownerId))
    .where(eq(incubatorProjects.id, id))
    .limit(1)
  if (!row) return NextResponse.json({ error: "项目不存在" }, { status: 404 })

  const project = row.project
  const sentences = (project.sentencesJson ?? []) as StudioSentence[]

  /*
    课时：和老项目兼容 —— 没有 lessons_json 的按「每 20 句一课时」切。
    这里用的和审核通过落库时**是同一对函数**，所以"预览看到几课时"就是
    "上架后有几课时"，不会出现审核员以为切了 3 节、上架变 1 节的情况。
  */
  const lessonDrafts =
    project.lessonsJson && project.lessonsJson.length > 0
      ? normalizeLessonDrafts(project.lessonsJson, sentences.length)
      : defaultLessonDrafts(sentences.length)
  const ranges = lessonRanges(lessonDrafts, sentences.length)

  return NextResponse.json({
    project: {
      id: project.id,
      title: project.title,
      status: project.status,
      sourceName: project.sourceName,
      sentenceCount: project.sentenceCount,
      rightsBasis: project.rightsBasis,
      reviewNote: project.reviewNote,
      courseId: project.courseId,
      coverUrl: project.coverUrl,
      takenDownAt: project.takenDownAt,
      takedownReason: project.takedownReason,
      llmCalls: project.llmCalls,
      cacheHit: project.cacheHit,
      createdAt: project.createdAt,
      reviewedAt: project.reviewedAt,
      ownerName: row.ownerName,
      ownerPhone: row.ownerPhone,
    },
    checks: checkStudioDraft(sentences),
    lessons: ranges,
    sentences: sentences.map((s, i) => ({
      index: i,
      english: s.english,
      chinese: s.chinese,
      wordCount: wordCount(s.english),
      flags: sentenceFlags(s),
    })),
  })
}
