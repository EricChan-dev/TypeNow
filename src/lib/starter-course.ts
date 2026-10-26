/**
 * 「开始第一课」的选课规则（纯函数，无 db / React 依赖）。
 *
 * ── 为什么需要它 ────────────────────────────────────────────────────────────
 *
 * 2026-10 的生产库数据显示 78% 的注册用户一句都没练过。排查后发现的直接原因
 * 不是内容不好，而是**首页对零练习用户没有任何通往练习页的入口**：
 * 首页仅有的两个练习链接（HomeClient 的 RecentCourses / 「继续学」）都要求
 * 用户已经有练习记录才渲染。于是新用户的真实路径是
 *
 *   /home → 我的课程 → 空态 → 课程广场 → 从 762 门课里自己挑
 *         → 课程详情 → 加入课程 → 立即学习 → 选模式 → 才开始敲第一句
 *
 * 六步、零引导，其中「从 762 门课里自己挑」对新手是最硬的一步。
 * 这个模块负责把「挑哪门」这件事从用户头上拿走。
 *
 * ── 为什么规则放在这里而不是路由里 ──────────────────────────────────────────
 *
 * 分级回退（入门课 → 零基础任何课 → 任意课）一旦写进 SQL，就没有任何地方能
 * 证明它按预期降级；而它恰恰是「万一 starter_courses 这个子分类是空的」时
 * 唯一能兜住新用户的东西。放进纯函数就能用单测钉住每一级。
 *
 * ⚠️ 本模块不得引入 db / drizzle：客户端也要 import 它做类型与兜底文案
 * （与 lib/trial-days、lib/free-time、lib/coins 同理）。
 */

/** 首选分类：零基础 / 入门课程（见 types/course.ts 的 COURSE_CATEGORIES）。 */
export const STARTER_CATEGORY = "beginner"
export const STARTER_SUBCATEGORY = "starter_courses"

export interface StarterCourse {
  courseId: string
  courseTitle: string
  /** 该课第一个（sort_order 最小、未软删）的课时；为空表示这门课没有可练内容。 */
  lessonId: string | null
  lessonTitle: string | null
  learnerCount: number
  /** 用于破平局与测试注入；DB 给 Date，JSON 给 string。 */
  createdAt: string | Date
}

function timeOf(v: string | Date): number {
  const t = v instanceof Date ? v.getTime() : new Date(v).getTime()
  return Number.isNaN(t) ? 0 : t
}

/**
 * 排序：学习人数多者在前，同分取更新的课。
 *
 * 次级键**不能省**：绝大多数课（尤其新导入的）`learner_count` 都是 0，
 * 没有稳定次序时同一个用户刷新两次可能拿到不同的「第一课」——
 * 这在课程广场翻页时表现为重复/漏课，在这里表现为「刷新一下推荐就变了」。
 */
export function compareStarterCourses(a: StarterCourse, b: StarterCourse): number {
  const byCount = (b.learnerCount ?? 0) - (a.learnerCount ?? 0)
  if (byCount !== 0) return byCount
  return timeOf(b.createdAt) - timeOf(a.createdAt)
}

/**
 * 按分级回退挑出一门课。
 *
 * `tiers` 从高到低排列（第一级最优）。空的分级被跳过 —— 这正是回退的语义：
 * `starter_courses` 一个都没有时落到「零基础任何课」，再没有才落到「任意课」。
 *
 * 任一级里**没有可练课时**（lessonId 为空）的课会被剔除：给用户一个点进去
 * 什么也练不了的按钮，比不给按钮更伤（这正是 content-audit 里 36 个空课时的
 * 用户可见后果）。整级都不可用时继续往下一级降。
 */
export function pickStarterCourse(tiers: StarterCourse[][]): StarterCourse | null {
  for (const tier of tiers) {
    const usable = tier.filter((c) => !!c.lessonId)
    if (usable.length === 0) continue
    return [...usable].sort(compareStarterCourses)[0] ?? null
  }
  return null
}
