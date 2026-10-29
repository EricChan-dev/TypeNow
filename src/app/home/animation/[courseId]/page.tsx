import Link from "next/link"
import { and, asc, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { courses, lessons } from "@/lib/db/schema"
import { aliveCourse, aliveLesson } from "@/lib/soft-delete"
import { AnimationPractice } from "@/components/home/animation/AnimationPractice"
// 路径注意：`practice.css` / `practice-fonts.css` 住在 `src/app/home/learn/`，
// 不是 `src/app/home/animation/`。本文件在 `[courseId]/` 里，所以是上两级。
// 引入顺序有语义：practice.css 是骨架（生成物，禁止手改），
// animation-practice.css 是本页的加法层，必须排在它之后。
import "../../learn/practice.css"
import "../../learn/practice-fonts.css"
import "../animation-practice.css"

export const dynamic = "force-dynamic"

/**
 * 【动画跟练】练习页。
 *
 * 两种形态共用一个路由，靠 `?lesson=` 区分：
 *   · 不带 lesson → 这一门课的**课时列表**（选一集开始）
 *   · 带 lesson   → 视频跟练界面
 *
 * 为什么不复用 `home/learn/[courseId]` 加一个 mode：
 *   那边是四模式共用一套 `practice_sessions.mode` 枚举（dictation/puzzle/
 *   learning/speaking），恢复进度、金币、结果页全都挂在那个枚举上。视频跟练
 *   的进度单位是**秒**而不是句序下标，硬接进去会让「继续练习」跳到错误位置。
 *   独立路由是更便宜的选择，代价（进度暂不落库）见组件顶部注释。
 */
export default async function AnimationCoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>
  searchParams: Promise<{ lesson?: string }>
}) {
  const { courseId } = await params
  const { lesson: lessonId } = await searchParams

  if (!db) {
    return <Notice text="数据库未配置。" />
  }

  const [course] = await db
    .select({
      id: courses.id,
      title: courses.title,
      description: courses.description,
    })
    .from(courses)
    .where(and(eq(courses.id, courseId), eq(courses.contentType, "video"), aliveCourse))
    .limit(1)

  if (!course) return <Notice text="课程不存在，或它不是动画课。" />

  const rows = await db
    .select({
      id: lessons.id,
      title: lessons.title,
      summary: lessons.summary,
      mediaUrl: lessons.mediaUrl,
      durationMs: lessons.durationMs,
      sortOrder: lessons.sortOrder,
    })
    .from(lessons)
    .where(and(eq(lessons.courseId, courseId), aliveLesson))
    .orderBy(asc(lessons.sortOrder))

  // ── 跟练界面 ───────────────────────────────────────────────────────────
  if (lessonId) {
    const lesson = rows.find((l) => l.id === lessonId)
    if (!lesson) return <Notice text="课时不存在。" />
    return (
      // `.practice-shell` 是练习页骨架的作用域根：逐词输入、主题变量、
      // 中文字幕隐藏等全部挂在它下面。没有这层，输入格会变成无样式裸 input。
      <div className="practice-shell">
        <div className="anim-topbar">
          <Link href={`/home/animation/${courseId}`} className="anim-back">
            ← {course.title}
          </Link>
          <span className="anim-course-title">{lesson.title}</span>
        </div>
        <AnimationPractice courseId={courseId} lessonId={lessonId} />
      </div>
    )
  }

  // ── 课时列表 ───────────────────────────────────────────────────────────
  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-10">
      <Link href="/home/animation" className="text-xs text-muted-foreground hover:underline">
        ← 动画跟练
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight">{course.title}</h1>
      {course.description ? (
        <p className="mt-2 text-sm text-muted-foreground">{course.description}</p>
      ) : null}

      {rows.length === 0 ? (
        <p className="mt-8 rounded-xl border border-border/60 bg-muted/30 px-4 py-6 text-sm text-muted-foreground">
          这门课还没有课时。
        </p>
      ) : (
        <ol className="mt-8 divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
          {rows.map((l, i) => {
            // 没有媒体地址的课时不给入口：点进去只会看到一片黑，
            // 用户会以为是播放器坏了，而不是「这集还没导入视频」。
            const ready = Boolean(l.mediaUrl)
            const inner = (
              <>
                <span className="w-8 shrink-0 text-xs tabular-nums text-muted-foreground">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{l.title}</span>
                  {l.summary ? (
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                      {l.summary}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {ready && l.durationMs
                    ? `${Math.round(l.durationMs / 60000)} 分钟`
                    : ready
                      ? "开始"
                      : "未导入视频"}
                </span>
              </>
            )
            return (
              <li key={l.id}>
                {ready ? (
                  <Link
                    href={`/home/animation/${courseId}?lesson=${l.id}`}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
                  >
                    {inner}
                  </Link>
                ) : (
                  <div className="flex cursor-not-allowed items-center gap-3 px-4 py-3 opacity-50">
                    {inner}
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

function Notice({ text }: { text: string }) {
  return (
    <div className="mx-auto max-w-3xl px-6 py-24 text-center text-sm text-muted-foreground">
      {text}
    </div>
  )
}
