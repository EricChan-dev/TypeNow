import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { courses } from "@/lib/db/schema"
import { aliveCourse } from "@/lib/soft-delete"
import { eq, and, sql } from "drizzle-orm"
import {
  EDITION_2026,
  EDITION_OLDER,
  editionLabel,
  GRADE_LABELS,
  isEditionKey,
  OTHER_VERSION,
  STAGES,
  TEXTBOOK_VERSIONS,
  UNGRADED_STAGE_KEY,
  UNGRADED_STAGE_LABEL,
  versionLabel,
} from "@/lib/textbook-taxonomy"

/**
 * 教材同步的筛选面（facets）：各学段 / 年级 / 版本下的课程数量。
 *
 * ── 为什么要单独一个接口 ────────────────────────────────────────────────────
 *
 * 实测数据非常不均：高中只有 10 门课、中职 7 门、某些年级只有 9 门。
 * 如果筛选按钮无条件全列出来，用户会点进一个空列表 —— 那比"少一个选项"糟得多。
 * 前端据此**只列出真的有内容的选项并显示数量**。
 *
 * ── 为什么必须包含「未分级」────────────────────────────────────────────────
 *
 * 生产库有 11 门已发布的 `school_sync` 课程 `sub_category_key IS NULL`
 * （实测 2026-09-29）。如果只按 STAGES 列分组，这 11 门课在教材同步页
 * **完全不可见** —— 用户会以为它们不存在。
 *
 * 注意区分两个容易混淆的概念：
 *   · **未分级**：`sub_category_key IS NULL` —— 课程没归到任何年级
 *   · **版本未回填**：`textbook_version IS NULL` —— 迁移跑了但回填脚本没跑
 * 前者是一个「分组」，后者是一个「过渡态」。字段名里刻意区分开。
 *
 * ── 为什么一次 GROUP BY 就够 ────────────────────────────────────────────────
 *
 * 课程表只有几百行，一次 `GROUP BY (sub_category_key, textbook_version)` 拿回
 * 几十行，聚合在 JS 里做。比拆成三四个查询更简单，也不会出现"三个查询口径不一致"。
 */
export async function GET() {
  try {
    if (!db) return NextResponse.json({ stages: [], versionReady: false, editions: [], defaultEdition: "" })

    const rows = await db
      .select({
        grade: courses.subCategoryKey,
        version: courses.textbookVersion,
        edition: courses.editionTag,
        count: sql<number>`count(*)`,
      })
      .from(courses)
      .where(
        and(eq(courses.categoryKey, "school_sync"), eq(courses.isPublished, 1), aliveCourse),
      )
      .groupBy(courses.subCategoryKey, courses.textbookVersion, courses.editionTag)

    // grade → version → count
    const byGrade = new Map<string, Map<string, number>>()
    // 未分级课程的版本分布（单独统计，不进 byGrade —— 它的 key 不是年级）
    const ungradedVersions = new Map<string, number>()
    let ungradedTotal = 0
    let versionReady = false
    /**
     * 年份维度的全局计数。
     *
     * 为什么**不**按年级细分：年份是「这批教材是新课标还是旧课标」的属性，
     * 它在各年级的分布完全由导入进度决定（现阶段 2026 全部未发布、旧版全发布），
     * 按年级拆开只会让每个年级都长出一模一样的两三个数字，白白多一层数据，
     * 而用户真正问的是「这个站上有没有 2026 版」。全局计数就够回答。
     */
    const editionCounts = new Map<string, number>()

    // 未登记的版本 key（如数据里残留的 eec/jiaoke54）统一并入「其他版本」，
    // 否则 versionLabel() 会对每个未知 key 都返回「其他版本」，
    // 筛选条上就会出现好几个同名按钮（2026-11-23 线上实际发生过）。
    const known = new Set(TEXTBOOK_VERSIONS.map((v) => v.key))
    const canonVersion = (k: string) => (k && !known.has(k) ? OTHER_VERSION : k)

    for (const row of rows) {
      const n = Number(row.count) || 0
      const versionKey = canonVersion(row.version ?? "")
      if (versionKey) versionReady = true
      const editionKey = row.edition ?? ""
      if (editionKey) editionCounts.set(editionKey, (editionCounts.get(editionKey) ?? 0) + n)

      // 没归年级的课单独归集
      if (!row.grade) {
        ungradedTotal += n
        if (versionKey) {
          ungradedVersions.set(versionKey, (ungradedVersions.get(versionKey) ?? 0) + n)
        }
        continue
      }

      const bucket = byGrade.get(row.grade) ?? new Map<string, number>()
      bucket.set(versionKey, (bucket.get(versionKey) ?? 0) + n)
      byGrade.set(row.grade, bucket)
    }

    /**
     * 显式声明为宽类型。
     *
     * 不这样做的话 TS 会把数组推断成 `STAGES.map(...)` 的形状（`key: StageKey`），
     * 于是最后追加「未分级」（key 是 `"ungraded"`，不是学段）会报类型错 ——
     * 而那个错误恰好反映了真实语义：未分级**不是**学段。
     */
    interface FacetStage {
      key: string
      label: string
      total: number
      versionUnclassified: number
      versions: { key: string; label: string; count: number }[]
      grades: {
        key: string
        label: string
        total: number
        versions: { key: string; label: string; count: number }[]
      }[]
    }

    const stages: FacetStage[] = STAGES.map((stage) => {
      const stageVersions = new Map<string, number>()
      let stageTotal = 0
      let versionUnclassified = 0

      const grades = stage.grades.map((gradeKey) => {
        const bucket = byGrade.get(gradeKey) ?? new Map<string, number>()
        let gradeTotal = 0
        const versions: { key: string; label: string; count: number }[] = []

        for (const [versionKey, count] of bucket) {
          gradeTotal += count
          if (versionKey) {
            stageVersions.set(versionKey, (stageVersions.get(versionKey) ?? 0) + count)
            versions.push({ key: versionKey, label: versionLabel(versionKey), count })
          } else {
            versionUnclassified += count
          }
        }
        // 版本按数量倒序：用户最可能选的版本排前面（人教版/外研版通常最大）
        versions.sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh"))

        stageTotal += gradeTotal
        return {
          key: gradeKey,
          label: GRADE_LABELS[gradeKey] ?? gradeKey,
          total: gradeTotal,
          versions,
        }
      })

      // 学段级版本汇总（「全部年级」时用）
      const versionSummary = [...stageVersions.entries()]
        .map(([key, count]) => ({ key, label: versionLabel(key), count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh"))

      return {
        key: stage.key,
        label: stage.label,
        total: stageTotal,
        versionUnclassified,
        versions: versionSummary,
        // 只保留真的有课的年级 —— 免得用户点进空列表
        grades: grades.filter((g) => g.total > 0),
      }
    }).filter((s) => s.total > 0)

    // 「未分级」作为最后一个分组追加。它没有年级子层（grades 为空）。
    if (ungradedTotal > 0) {
      const versions = [...ungradedVersions.entries()]
        .map(([key, count]) => ({ key, label: versionLabel(key), count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh"))
      stages.push({
        key: UNGRADED_STAGE_KEY,
        label: UNGRADED_STAGE_LABEL,
        total: ungradedTotal,
        versionUnclassified: ungradedTotal - versions.reduce((s, v) => s + v.count, 0),
        versions,
        grades: [],
      })
    }

    /**
     * 年份筛选条的选项：**只列出真的有已发布课程的年份**。
     *
     * 与年级/版本同一取舍 —— 点进去是空列表比少一个选项糟得多。
     * 现阶段 2026 课一门都没发布，所以这里会返回空数组，前端据此
     * 不渲染年份行（而不是渲染一个点了没结果的「2026版」）。
     *
     * `older` 排最后：它是兜底桶，不是用户主动想选的东西。
     */
    const editions = [...editionCounts.entries()]
      .filter(([key, count]) => count > 0 && isEditionKey(key))
      .map(([key, count]) => ({ key, label: editionLabel(key), count }))
      .sort((a, b) => {
        if (a.key === EDITION_OLDER) return 1
        if (b.key === EDITION_OLDER) return -1
        return b.key.localeCompare(a.key)
      })

    /**
     * 默认选中年份：「等课程都上线后默认选中 2026」。
     *
     * 但这条规则**必须由数据判定**，不能前端硬编码 —— 2026 课程若一门都没发布，
     * 默认选中就会让用户一进页面看到「共 0 门课程」。所以只有当 2026 真有
     * 已发布课程时才返回它，否则返回空串（= 全部年份，新旧混排）。
     *
     * 前端只在「用户没做任何选择」时用它，所以这里返不返不影响老用户的记忆。
     */
    const defaultEdition = (editionCounts.get(EDITION_2026) ?? 0) > 0 ? EDITION_2026 : ""

    return NextResponse.json({ stages, versionReady, editions, defaultEdition })
  } catch (e) {
    console.error("[courses/textbook-facets]", e)
    return NextResponse.json({ error: "加载筛选条件失败" }, { status: 500 })
  }
}
