import Link from "next/link"
import { and, asc, eq, sql } from "drizzle-orm"
import { BarChart3, BookOpen, ChevronLeft, Clapperboard, Clock, Film, ListOrdered, Timer } from "lucide-react"
import { db } from "@/lib/db"
import { courses, lessons, sentences } from "@/lib/db/schema"
import { aliveCourse, aliveLesson, aliveSentence } from "@/lib/soft-delete"
import { videoCategoryLabel, videoCategoryOf } from "@/lib/video-categories"
import { AnimationPractice } from "@/components/home/animation/AnimationPractice"
import { parseVideoMode } from "@/lib/video-practice-mode"
import { AnimationCourseIntro } from "@/components/home/animation/AnimationCourseIntro"
import { AcquireCourseButton } from "@/components/home/animation/AcquireCourseButton"
import {
  EpisodeStartButton,
  StartPracticeButton,
} from "@/components/home/animation/VideoModeEntry"
// 路径注意：`practice.css` / `practice-fonts.css` 住在 `src/app/home/learn/`，
// 不是 `src/app/home/animation/`。本文件在 `[courseId]/` 里，所以是上两级。
// 引入顺序有语义：practice.css 是骨架（生成物，禁止手改），
// animation-practice.css 是本页的加法层，必须排在它之后。
import "../../learn/practice.css"
import "../../learn/practice-fonts.css"
// 顶栏三层（`.header-top` / `.header-progress` / `.header-meta`）的布局规则全在
// practice-ui-tuning.css 里 —— 少这一行，复用的 `.cyber-header` 会退回 practice.css
// 的「44px 单行岛」，三层挤成一行、标题被压扁（2026-11 实测）。
// 它必须排在 practice.css 之后、animation-practice.css 之前。
import "../../learn/practice-ui-tuning.css"
// 与句子练习页共用柔和浅色主题与自定义强调色变量，避免视频页浅色模式割裂
import "../../learn/practice-soft-theme.css"
// 与句子练习页共用同一个「常见问题」弹窗样式
import "../../learn/practice-faq.css"
// 视频跟练的设置面板就是句子练习页那个组件（`surface="video"`），
// 样式必须一并引入，否则 portal 出去的 `.psx-*` 全是裸 DOM。
import "../../learn/practice-settings-panel.css"
import "../../courses/course-detail.css"
// 模式选择弹窗（`.msm-*`）的样式住在这里。少这一行的话 `ModePicker` 会照常
// 挂载到 body 上，但没有任何样式 —— 看起来就是「点按钮没反应」。
import "../../courses/mode-select-modal.css"
// 过渡页样式与文本课共用同一份，避免两处各写一套 loading 样式。
import "../../learn/practice-loading.css"
import "../animation-practice.css"
// 练习页「退出」弹窗（两个练习页共用，手写族）
import "../../learn/exit-practice-modal.css"
// 顶栏模式切换下拉与句子练习页同源
import "../../learn/mode-switcher.css"

export const dynamic = "force-dynamic"

/**
 * 【视频跟练】课程详情 + 练习页。
 *
 * 两种形态共用一个路由，靠 `?lesson=` 区分：
 *   · 不带 lesson → 这门课的**详情页**（封面 + 简介 + 课程目录）
 *   · 带 lesson   → 视频跟练界面（全屏沉浸，见 lib/immersive-route.ts）
 *
 * 为什么详情页长这样：
 *   用户 2026-11 的要求是「ui 类似句子课程的详情页」。句子课详情
 *   （components/home/courses/CourseDetailClient.tsx）的视觉语言是
 *   `.detailname`（左封面 460px + 右标题/元信息/主按钮）+ `.lesson-list-section`
 *   （编号方块 + 标题 + 两行简介 + 「N 句」+ 行尾按钮）。这里**直接复用那份
 *   course-detail.css**，而不是在 Tailwind 里仿一遍 —— 仿出来的第二天就会漂移。
 *   代价是要一并接受它的 `min-width: 1140px`（PC 优先），这与练习页的键盘优先
 *   定位是一致的。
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
  searchParams: Promise<{ lesson?: string; mode?: string }>
}) {
  const { courseId } = await params
  // `?mode=` 决定这一次练哪一档（观看 / 中译英 / 听写 / 跟读），缺省中译英
  // （见 lib/video-practice-mode.ts 的 DEFAULT_VIDEO_MODE）。
  const { lesson: lessonId, mode: modeParam } = await searchParams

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
      // 视频课的剧集名是英文（`Muddy Puddles`），中文名由 00064 的 title_zh 提供；
      // 详情页要「中英文标题」，缺中文时只渲染英文一行。
      titleZh: lessons.titleZh,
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
    // `.practice-shell.anim-shell`（沉浸外壳 + 练习页主题）由 AnimationPractice
    // **自己渲染**：明暗开关要写在那层元素的 `data-theme` 上，而这个文件是
    // 服务端组件，拿不到客户端的偏好。这里只负责把数据传下去。
    // `key` 仍按模式：换模式要整体重挂（模式决定这一页有几个阶段）。
    return (
      <AnimationPractice
        key={parseVideoMode(modeParam)}
        courseId={courseId}
        lessonId={lessonId}
        courseTitle={course.title}
        mode={parseVideoMode(modeParam)}
      />
    )
  }

  // ── 详情页 ─────────────────────────────────────────────────────────────
  const ready = rows.filter((l) => l.mediaUrl)
  const totalMs = rows.reduce((sum, l) => sum + (l.durationMs ?? 0), 0)
  const firstReady = ready[0]
  const category = videoCategoryLabel(videoCategoryOf(course.subCategoryKey))

  // 用一次 group by 拿全，不按课循环查（N+1）。
  // sentences 上没有 courseId（它挂 lessonId），所以按 courseId 过滤要 join 一次。
  const sentenceCounts = new Map<string, number>()
  if (rows.length > 0) {
    const counts = await db
      .select({ lessonId: sentences.lessonId, total: sql<number>`count(*)` })
      .from(sentences)
      .innerJoin(lessons, eq(lessons.id, sentences.lessonId))
      // 必须带 `aliveSentence`：Muddy Puddles 有 11 行是软删的重复导入，
      // 不过滤就会把「54 句」写在目录上，而实际能播的只有 43 句。
      .where(and(eq(lessons.courseId, courseId), aliveSentence))
      .groupBy(sentences.lessonId)
    for (const c of counts) {
      // lessonId 在 schema 里可空（历史数据有挂空课的句子），空值直接跳过：
      // 它不可能对上任何一集，收进 Map 只会让类型变宽。
      if (c.lessonId) sentenceCounts.set(c.lessonId, Number(c.total))
    }
  }

  // 课程概览要的「总句子数」：就是上面那份 Map 的合计，不额外查库。
  const totalSentences = [...sentenceCounts.values()].reduce((sum, n) => sum + n, 0)

  return (
    <div className="course-detail">
      <div className="maxWidth">
        <div className="location">
          {/* `.back` 是 28×28 的方形图标位（宽度写死在 course-detail.css 里），
              文字不能塞进它里面，否则会被挤成两行 —— 标签要放到紧邻的 h2 里，
              和句子课详情页的返回条同构。 */}
          <div className="back">
            <Link href="/home/animation" aria-label="返回视频跟练">
              <i>
                <ChevronLeft size={20} />
              </i>
            </Link>
          </div>
          <h2>
            <Link href="/home/animation" style={{ color: "inherit", textDecoration: "none" }}>
              <span style={{ paddingTop: 0 }}>视频跟练</span>
            </Link>
          </h2>
        </div>

        {/* ── Hero：封面 + 标题 + 元信息 + 开始按钮 ── */}
        <div className="detailname">
          <div className="img">
            {course.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={course.coverUrl} alt="" />
            ) : (
              <div className="anim-cover-empty">
                <Clapperboard size={40} />
              </div>
            )}
          </div>
          <div className="text">
            <h2>{course.title}</h2>
            <div className="course-meta-line">
              <span className="anim-meta">{category}</span>
              <span className="anim-meta">
                <Film size={12} /> {ready.length} 集
              </span>
              {totalMs > 0 && (
                <span className="anim-meta">
                  <Clock size={12} /> {Math.round(totalMs / 60000)} 分钟
                </span>
              )}
            </div>
            {course.description ? <p className="anim-lead">{course.description}</p> : null}
            <div className="course-actions">
              {firstReady ? (
                <StartPracticeButton
                  courseId={courseId}
                  lessonId={firstReady.id}
                  label={ready.length === rows.length ? "开始跟练" : "开始跟练（第 1 集）"}
                />
              ) : (
                <p className="anim-lead">这门课还没有导入视频，暂时不能跟练。</p>
              )}
              {/*
                视频课的练习不落库（进度单位是秒，只读不写），所以「练过」不会
                把它带进「我的课程」。这颗按钮就是它唯一的入口：
                加入后和句子课一样出现在列表里，卡片会跳回本页。
              */}
              <AcquireCourseButton courseId={courseId} />
            </div>
          </div>
        </div>

        {/* ── 课程简介（与句子课详情页同构，共用 .ai-intro-section）── */}
        <AnimationCourseIntro courseId={courseId} />

        {/* ── 课程概览（对应句子课详情页的「学习统计」四卡位）──
            句子课那四张卡是**用户维度**的（练习次数/完成句子/错题数/学习时长），
            视频课的跟练进度不落库（`AnimationPractice` 只读不写），拿不到这些数，
            硬填 0 等于造数据。这里改成**课程维度**的静态事实：集数、总句数、
            总时长、平均每集长度——同一套 `.stats-cards` 网格，版式不塌，
            而每个数字都能从本页已有的查询里算出来。 */}
        <div className="study-stats-section">
          <h5>
            <i>
              <BarChart3 size={20} />
            </i>
            课程概览
          </h5>
          <div className="stats-cards">
            <div className="stat-card">
              <div className="stat-icon practice">
                <i>
                  <Film size={22} />
                </i>
              </div>
              <div className="stat-info">
                <span className="stat-value">{ready.length}</span>
                <span className="stat-label">可跟练集数</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon sentences">
                <i>
                  <BookOpen size={22} />
                </i>
              </div>
              <div className="stat-info">
                <span className="stat-value">{totalSentences}</span>
                <span className="stat-label">总句子数</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon time">
                <i>
                  <Clock size={22} />
                </i>
              </div>
              <div className="stat-info">
                <span className="stat-value">{Math.round(totalMs / 60000)} 分钟</span>
                <span className="stat-label">视频总时长</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-icon mistakes">
                <i>
                  <Timer size={22} />
                </i>
              </div>
              <div className="stat-info">
                <span className="stat-value">
                  {ready.length > 0 ? formatDuration(Math.round(totalMs / ready.length)) : "—"}
                </span>
                <span className="stat-label">平均每集</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── 课程目录 ── */}
        <div className="lesson-list-section">
          <div className="section-header">
            <h3>
              <i>
                <ListOrdered size={22} />
              </i>
              课程目录
            </h3>
            <div className="header-right">
              <span className="lesson-count">共 {rows.length} 课节</span>
            </div>
          </div>

          {rows.length === 0 ? (
            <p className="anim-lead">这门课还没有课时。</p>
          ) : (
            <ul className="lesson-list">
              {rows.map((l, idx) => (
                <li className="lesson-item-wrapper" key={l.id}>
                  <div className="lesson-item">
                    <div className="lesson-number">{String(idx + 1).padStart(2, "0")}</div>
                    <div className="lesson-content">
                      <span className="lesson-title">
                        {l.title}
                        {/* 「Hello, Everybody」+「大家好」：中文名紧跟英文名，同一行
                            左侧对齐（用户要求「课时显示中英文标题」）。用 span 而不是
                            另起一行，是为了不把每集的高度撑成两倍 —— 52 集一屏能看到
                            的条数直接减半。 */}
                        {l.titleZh ? <span className="lesson-title-zh">{l.titleZh}</span> : null}
                      </span>
                      {l.summary ? <p className="lesson-description">{l.summary}</p> : null}
                    </div>
                    <div className="lesson-right">
                      <span className="sentence-count">{sentenceCounts.get(l.id) ?? 0} 句</span>
                      {l.durationMs ? (
                        <span className="last-practice-time">
                          <i>
                            <Clock size={12} />
                          </i>
                          {formatDuration(l.durationMs)}
                        </span>
                      ) : null}
                    </div>
                    <div className="lesson-actions">
                      <EpisodeStartButton
                        courseId={courseId}
                        lessonId={l.id}
                        disabled={!l.mediaUrl}
                        label={l.mediaUrl ? "开始" : "未导入"}
                      />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}

/** 「5:36」这种课长；与练习页控制条上的时间格式一致。 */
function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}

function Notice({ text }: { text: string }) {
  return (
    <div className="mx-auto max-w-3xl px-6 py-24 text-center text-sm text-muted-foreground">
      {text}
    </div>
  )
}
