import Link from "next/link"
import { and, asc, eq, sql } from "drizzle-orm"
import { db } from "@/lib/db"
import { courses, lessons } from "@/lib/db/schema"
import { aliveCourse, aliveLesson } from "@/lib/soft-delete"

/**
 * 【动画跟练】课程列表。
 *
 * 为什么单独一个入口，而不是塞进现有的「分级阅读」列表：
 *   视频课与文本课的**判断依据不是分类，而是 courses.content_type**。
 *   分级阅读（graded_reading）底下既有 49 门纯文本课，将来也会混进动画课；
 *   用分类过滤会把两批内容搅在一起，而用户在两种课里的动作完全不同
 *   （看视频敲句子 vs 纯敲句子），列表页的卡片形态也该不同。
 *
 * 直接查库而不是走 /api/courses/list：这是 RSC，没有客户端水合的额外往返；
 * 而且列表页不需要「我的进度」这类个性化数据，静态查询即可。
 */
export const dynamic = "force-dynamic"

export default async function AnimationIndexPage() {
  if (!db) {
    return (
      <div className="mx-auto max-w-5xl px-6 py-16 text-sm text-muted-foreground">
        数据库未配置。
      </div>
    )
  }

  const rows = await db
    .select({
      id: courses.id,
      title: courses.title,
      description: courses.description,
      coverUrl: courses.coverUrl,
      subCategoryKey: courses.subCategoryKey,
      lessonCount: sql<number>`count(${lessons.id})`.as("lesson_count"),
    })
    .from(courses)
    .leftJoin(lessons, and(eq(lessons.courseId, courses.id), aliveLesson))
    .where(and(eq(courses.contentType, "video"), eq(courses.isPublished, 1), aliveCourse))
    .groupBy(courses.id)
    .orderBy(asc(courses.title))

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-10">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight">动画跟练</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          边看动画边把台词敲出来。视频会一句一句地停下来，播完一句就等你敲完，再播下一句。
        </p>
      </header>

      {rows.length === 0 ? (
        <p className="rounded-xl border border-border/60 bg-muted/30 px-4 py-6 text-sm text-muted-foreground">
          还没有上架的动画课程。导入一集之后就会出现在这里。
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((c) => (
            <li key={c.id}>
              <Link
                href={`/home/animation/${c.id}`}
                className="group block overflow-hidden rounded-xl border border-border/60 bg-card transition-colors hover:border-border"
              >
                <div className="aspect-video overflow-hidden bg-muted">
                  {c.coverUrl ? (
                    // 封面沿用课程封面（1440×960 → 16:9 裁切），没有封面时留纯色块，
                    // 不塞占位图 —— 视频课的封面就是它的海报帧，缺了应该显眼。
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={c.coverUrl}
                      alt=""
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : null}
                </div>
                <div className="px-4 py-3">
                  <p className="text-sm font-medium">{c.title}</p>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {c.description ?? "共 " + c.lessonCount + " 集"}
                  </p>
                  <p className="mt-2 text-[11px] text-muted-foreground/70">
                    {c.lessonCount} 集 · {c.subCategoryKey ?? "动画"}
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
