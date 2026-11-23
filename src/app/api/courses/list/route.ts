import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { courses, lessons, userAcquiredCourses, userCourseProgress } from "@/lib/db/schema"
import { aliveCourse } from "@/lib/soft-delete"
import { getSession } from "@/lib/auth/session"
import { eq, and, sql, desc, asc, inArray, isNull, like, notLike, type SQL } from "drizzle-orm"
import { VOCAB_GRADE_NONE, VOCAB_VERSION_NONE, vocabGradeCondition } from "@/lib/vocab-grade"
import type { SortMode } from "@/types/course"
import { isCourseTypeFilter } from "@/types/course"
import { gradesOfStage, isUngradedStage } from "@/lib/textbook-taxonomy"
import { YEAR_2026, YEAR_OLDER, YEAR_2026_TITLE_PATTERN } from "@/lib/textbook-sync"
// 搜索条件与 /api/courses/counts 共用唯一实现 —— 两边必须逐字一致，
// 否则标签上的数字会和点进去看到的列表对不上（见 lib/course-query.ts）。
import { courseSearchCondition } from "@/lib/course-query"

/** 把查询串转成整数；解析失败或非有限值一律回退默认，避免 NaN 进 SQL。 */
function toInt(raw: string | null, fallback: number): number {
  const n = Number(raw)
  return Number.isFinite(n) ? Math.trunc(n) : fallback
}

export async function GET(request: Request) {
  try {
    if (!db) return NextResponse.json({ data: [], total: 0 })

    const { searchParams } = new URL(request.url)
    // pageSize 必须有上限：之前可以传 100000 一次拖走整张课程表
    const page = Math.max(1, toInt(searchParams.get("current"), 1))
    const pageSize = Math.min(100, Math.max(1, toInt(searchParams.get("pageSize"), 20)))
    const offset = (page - 1) * pageSize
    const categoryKey = searchParams.get("categoryKey")
    const subCategoryKey = searchParams.get("subCategoryKey")
    const search = searchParams.get("search")?.trim()
    const sortMode = (searchParams.get("sortMode") ?? "latest") as SortMode
    // ── 教材同步的两个维度（见 lib/textbook-taxonomy）────────────────────────
    //   stage          —— 学段，映射成一组 sub_category_key（「全部年级」时用）
    //   textbookVersion —— 教材版本，对应 courses.textbook_version
    // 年级本身复用既有的 subCategoryKey（具体某个年级时用它更精确）。
    const stage = searchParams.get("stage")
    const textbookVersion = searchParams.get("textbookVersion")
    // ── 单词课的年级（见 lib/vocab-grade 顶部的「为什么从标题推」）──────────
    // 只有单词课需要它：教材同步课有真正的年级列（sub_category_key），
    // 这里传了也不会冲突 —— 条件按标题字样匹配，别的分类标题里没这些字样。
    const vocabGrade = searchParams.get("vocabGrade")
    // ── 课型轴（见 types/course 的 COURSE_TYPE_FILTERS）──────────────────────
    //   `?contentType=video` → 只要视频课。与 categoryKey 互斥使用：前端只有一条
    //   activeMainTab 状态（一排标签里点哪个亮哪个），所以两者不会同时生效。
    //   白名单校验：不是已知课型就当没传，避免拼错的参数把过滤悄悄吞掉。
    const contentTypeRaw = searchParams.get("contentType")
    const contentType = contentTypeRaw && isCourseTypeFilter(contentTypeRaw) ? contentTypeRaw : null

    // 软删除的课程对学习者不可见（见 lib/soft-delete）
    // 视频课在这里**不再排除**：课程广场就是「所有课程」（2026-11 用户要求）。
    // 视频课既出现在「全部课程」里，也能用 `?contentType=video` 单独筛出来。
    const conditions = [eq(courses.isPublished, 1), aliveCourse]
    if (contentType) conditions.push(eq(courses.contentType, contentType))
    if (categoryKey && categoryKey !== "all") conditions.push(eq(courses.categoryKey, categoryKey))
    if (subCategoryKey) {
      conditions.push(eq(courses.subCategoryKey, subCategoryKey))
    } else if (stage) {
      if (isUngradedStage(stage)) {
        // 「未分级」= sub_category_key IS NULL。生产库有 11 门这样的课，
        // 不给入口就等于它们从教材同步页里凭空消失。
        conditions.push(isNull(courses.subCategoryKey))
      } else {
        // 「全部年级」：展开成该学段的年级集合。
        // 未知 stage 会得到空数组 —— 这时必须返回空结果，**不能**退化成"不加条件"，
        // 否则一个拼错的 URL 会把整个课程库倒出来。
        const grades = gradesOfStage(stage)
        conditions.push(
          inArray(courses.subCategoryKey, grades.length > 0 ? [...grades] : ["__none__"]),
        )
      }
    }
    if (textbookVersion === VOCAB_VERSION_NONE) {
      // 「未标版本」= textbook_version IS NULL。单词课里这类是**非教材同步**词表
      // （阅读记单词、商务词汇…），实测 28 本 —— 它们没有版本是正常的，
      // 给个能点进去的桶，比让它们在任何版本筛选下都消失要好。
      conditions.push(isNull(courses.textbookVersion))
    } else if (textbookVersion) {
      conditions.push(eq(courses.textbookVersion, textbookVersion))
    }
    // ── 出版年份（教材同步页的「2026版 / 更早版本」）────────────────────────
    // 判据用标题里的年份标记，不用 edition_tag：edition_tag=2026 在 school_sync
    // 下有 317 门，其中 47 门是「【人教版】高中必修一【课本同步】」这类旧写法，
    // 划进「2026版」会让用户觉得筛错了（详见 lib/textbook-sync 的 YEAR_2026 注释）。
    // 非这两个值一律当「全部年份」，拼错的参数不会把列表筛空。
    const editionYear = searchParams.get("editionYear")
    if (editionYear === YEAR_2026) {
      conditions.push(like(courses.title, YEAR_2026_TITLE_PATTERN))
    } else if (editionYear === YEAR_OLDER) {
      conditions.push(notLike(courses.title, YEAR_2026_TITLE_PATTERN))
    }
    const gradeCondition = vocabGradeCondition(vocabGrade)
    if (gradeCondition) conditions.push(gradeCondition)
    const searchCondition = courseSearchCondition(search)
    if (searchCondition) conditions.push(searchCondition)
    const where = and(...conditions)

    // 统一用数组 + 展开传给 orderBy，次级排序键才能类型安全地表达。
    let orderBy: SQL[]
    switch (sortMode) {
      // 「最热门」按真实学习人数（learner_count，user/progress 每人每课 +1）排。
      // 不用 usage_count：那是从未被任何代码累加的死字段，全 0，排序等于随机。
      // 次级按 createdAt 破平局 —— 热门数相同的课（多数为 0）若没有稳定次序，
      // 翻页时会出现前后页重复/漏课。
      case "most_used": orderBy = [desc(courses.learnerCount), desc(courses.createdAt)]; break
      case "name": orderBy = [asc(courses.title)]; break
      case "latest":
      default: orderBy = [desc(courses.createdAt)]; break
    }

    const [rows, [{ total }]] = await Promise.all([
      db
        .select({
          // ── 列表裁列（2026-10 一档性能优化）────────────────────────────────
          // 不再 `...getTableColumns(courses)` 整行拖走：列表卡片只需要下面这些。
          //   description —— text 列（课程简介只在详情页展示，卡片不读）；
          //   usage_count —— 从未被累加的死字段（排序注释见下）；
          //   created_by / deleted_at / deleted_batch —— 内部列，不该进公开载荷。
          // cover_url 曾是 mediumtext（后台曾把整张封面转 base64 塞进来）——
          // 上传链路已改为文件存储（/api/admin/upload/image），cover_url 回到
          // 几十字节的路径，可以保留在列表里。
          id: courses.id,
          title: courses.title,
          coverUrl: courses.coverUrl,
          source: courses.source,
          sourceName: courses.sourceName,
          sourceAvatar: courses.sourceAvatar,
          categoryKey: courses.categoryKey,
          subCategoryKey: courses.subCategoryKey,
          textbookVersion: courses.textbookVersion,
          // 卡片靠它决定点击去哪：video → /home/animation/[id]，text → 商城/学习详情。
          // 广场放开视频课后这一列**必须**返回，否则视频课会被链到句子课详情页。
          contentType: courses.contentType,
          learnerCount: courses.learnerCount,
          isPublished: courses.isPublished,
          createdAt: courses.createdAt,
          // 课本同步卡片要显示「N课时」：相关子查询数该课未删除的课节。
          // 放共享列表接口而不是单独开端点 —— 广场页多拿一个字段没有副作用。
          //
          // 为什么 where 用 sql.raw 写全限定名：drizzle 在 select 字段的 sql``
          // 模板里把列渲染成**不带表前缀**的裸列名（.toSQL() 实测得到
          // `course_id` = `id`）。这条裸 `id` 落在关联子查询里会先命中内表
          // lessons 自己的 id 列，条件永远为假，count 恒为 0 —— 线上所有
          // 课程卡片因此都不显示「N课时」。raw 里显式写 `表`.`列` 才能稳定
          // 关联到外层 courses；表名/列名与 schema.ts 中 lessons 定义一致。
          lessonCount: sql<number>`(select count(*) from ${lessons} ${sql.raw(
            "where `lessons`.`course_id` = `courses`.`id` and `lessons`.`deleted_at` is null",
          )})`,
        })
        .from(courses)
        .where(where)
        .limit(pageSize)
        .offset(offset)
        .orderBy(...orderBy),
      db.select({ total: sql<number>`count(*)` }).from(courses).where(where),
    ])

    /**
     * 「这门课是否已经在我课程里」= 已获取 ∪ 练习过（与 /api/courses/mine 同口径）。
     *
     * 为什么让列表接口带上它：课程广场 / 教材同步的卡片如果对已加入的课程仍然跳
     * 商城详情（获取页），用户就找不到「开始学习」的入口 —— 已获取的课在商城
     * 详情里没有练习按钮。带上 owned 后，卡片直接链到 /home/courses/[id]。
     *
     * 未登录（理论上 /home 内部页面都已登录）时 owned 全为 false，行为退回旧版。
     */
    let ownedIds = new Set<string>()
    const session = await getSession()
    if (session) {
      const [acquired, progress] = await Promise.all([
        db
          .select({ courseId: userAcquiredCourses.courseId })
          .from(userAcquiredCourses)
          .where(eq(userAcquiredCourses.userId, session.userId)),
        db
          .select({ courseId: userCourseProgress.courseId })
          .from(userCourseProgress)
          .where(eq(userCourseProgress.userId, session.userId)),
      ])
      ownedIds = new Set([...acquired, ...progress].map((r) => r.courseId))
    }
    const data = rows.map((row) => ({ ...row, owned: ownedIds.has(row.id) }))

    return NextResponse.json({ data, total })
  } catch (e) {
    console.error("[courses/list]", e)
    return NextResponse.json({ error: "加载课程失败" }, { status: 500 })
  }
}
