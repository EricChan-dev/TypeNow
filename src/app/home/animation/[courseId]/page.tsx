import Link from "next/link"
import { and, asc, eq } from "drizzle-orm"
import { Clapperboard, Play, Clock, Film } from "lucide-react"
import { db } from "@/lib/db"
import { courses, lessons } from "@/lib/db/schema"
import { aliveCourse, aliveLesson } from "@/lib/soft-delete"
import { videoCategoryLabel, videoCategoryOf } from "@/lib/video-categories"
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
 * 【视频跟练】课程详情 + 练习页。
 *
 * 两种形态共用一个路由，靠 `?lesson=` 区分：
 *   · 不带 lesson → 这门课的**详情页**（封面 + 简介 + 分集列表）
 *   · 带 lesson   → 视频跟练界面（全屏沉浸，见 lib/immersive-route.ts）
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
      coverUrl: courses.coverUrl,
      subCategoryKey: courses.subCategoryKey,
    })
    .from(courses)
    .where(and(eq(courses.id, courseId), eq(courses.contentType, "video"), aliveCourse))
    .limit(1)

  if (!course) return <Notice text="课程不存在，或它不是视频课。" />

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
    // `.anim-shell` 是这一页的沉浸层：拔掉练习骨架的圆角/外边距，
    // 让播放器直接吃满视口（见 animation-practice.css 顶部）。
    // `.practice-shell` 仍然要留 —— 逐词输入、主题变量全都挂在它下面。
    return (
      <div className="practice-shell anim-shell">
        <AnimationPractice
          courseId={courseId}
          lessonId={lessonId}
          courseTitle={course.title}
        />
      </div>
    )
  }

  // ── 详情页 ─────────────────────────────────────────────────────────────
  const ready = rows.filter((l) => l.mediaUrl)
  const totalMs = rows.reduce((sum, l) => sum + (l.durationMs ?? 0), 0)
  const firstReady = ready[0]
  const category = videoCategoryLabel(videoCategoryOf(course.subCategoryKey))

  return (
    <div className="mx-auto w-full max-w-5xl px-6 py-8">
      <Link
        href="/home/animation"
        className="text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        ← 视频跟练
      </Link>

      {/* ── Hero：封面 + 简介 + 开始按钮 ── */}
      <div className="mt-4 grid gap-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:items-start">
        <div className="overflow-hidden rounded-xl border border-border/60 bg-muted">
          <div className="aspect-video">
            {course.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={course.coverUrl} alt="" className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-muted-foreground/40">
                <Clapperboard size={40} />
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{course.title}</h1>
          {course.description ? (
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              {course.description}
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1">
              <Film size={12} />
              {category}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1">
              <Clapperboard size={12} />
              {ready.length} 集
            </span>
            {totalMs > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1">
                <Clock size={12} />
                {Math.round(totalMs / 60000)} 分钟
              </span>
            )}
          </div>

          {firstReady ? (
            <Link
              href={`/home/animation/${courseId}?lesson=${firstReady.id}`}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-foreground px-4 py-2 text-sm font-medium text-background transition-opacity hover:opacity-90"
            >
              <Play size={14} />
              {ready.length === rows.length ? "开始跟练" : "开始跟练（第 1 集）"}
            </Link>
          ) : (
            <p className="mt-5 text-xs text-muted-foreground">
              这门课还没有导入视频，暂时不能跟练。
            </p>
          )}
        </div>
      </div>

      {/* ── 分集列表 ── */}
      <h2 className="mt-10 mb-3 text-sm font-medium text-muted-foreground">分集</h2>
      {rows.length === 0 ? (
        <p className="rounded-xl border border-border/60 bg-muted/30 px-4 py-6 text-sm text-muted-foreground">
          这门课还没有课时。
        </p>
      ) : (
        <ol className="overflow-hidden rounded-xl border border-border/60">
          {rows.map((l, i) => {
            // 没有媒体地址的课时不给入口：点进去只会看到一片黑，
            // 用户会以为是播放器坏了，而不是「这集还没导入视频」。
            const playable = Boolean(l.mediaUrl)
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
                  {playable && l.durationMs
                    ? `${Math.round(l.durationMs / 60000)} 分钟`
                    : playable
                      ? "开始"
                      : "未导入"}
                </span>
                {playable && (
                  <Play
                    size={14}
                    className="shrink-0 text-muted-foreground/40 transition-colors group-hover:text-foreground"
                  />
                )}
              </>
            )
            return (
              <li key={l.id} className="border-b border-border/60 last:border-b-0">
                {playable ? (
                  <Link
                    href={`/home/animation/${courseId}?lesson=${l.id}`}
                    className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/40"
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
