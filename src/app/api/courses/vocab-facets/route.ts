import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { courses } from "@/lib/db/schema"
import { aliveCourse } from "@/lib/soft-delete"
import { and, eq } from "drizzle-orm"
import { OTHER_VERSION, OTHER_VERSION_LABEL, versionLabel } from "@/lib/textbook-taxonomy"
import {
  parseVocabGrade,
  VOCAB_GRADE_FILTERS,
  VOCAB_GRADE_NONE,
  VOCAB_VERSION_NONE,
} from "@/lib/vocab-grade"

/**
 * 单词课的筛选面（facets）：各年级 / 各教材版本下有多少本词表。
 *
 * ── 为什么单独一个接口，不复用 textbook-facets ──────────────────────────────
 *
 * `/api/courses/textbook-facets` 统计的是 `category_key='school_sync'`，
 * 年级直接读 `sub_category_key`。单词课的年级**不存在于任何列**里，
 * 只能从标题推（原因写在 `lib/vocab-grade.ts` 顶部）。两套数据的键名
 * 也不一样（那边是 `grade_1`…，这边是标题字样），硬塞进同一个接口
 * 会让「改教材同步分类法」静默影响单词课。
 *
 * ── 为什么在 JS 里聚合，而不是 GROUP BY ────────────────────────────────────
 *
 * 「年级」是推导值，不是列 —— SQL 里没有它可分组。整张单词课表实测
 * 144 行（2026-11），一次全取回来在内存里分组比写十几个 `COUNT(*) … LIKE`
 * 更简单，也**天然与列表口径一致**：两边都调 `parseVocabGrade` /
 * `vocabGradeCondition`，共用同一张 pattern 表（见 lib/vocab-grade 顶部
 * 「一致性的硬约束」）。
 *
 * 只返回 count>0 的选项：点进空列表比少一个选项糟得多（同 textbook-facets）。
 */
export async function GET() {
  try {
    if (!db) return NextResponse.json({ grades: [], versions: [], byGrade: {}, total: 0 })

    const rows = await db
      .select({ title: courses.title, version: courses.textbookVersion })
      .from(courses)
      .where(and(eq(courses.categoryKey, "vocabulary"), eq(courses.isPublished, 1), aliveCourse))

    /** gradeKey | "__none__" → versionKey | "__none__" → count */
    const byGrade = new Map<string, Map<string, number>>()
    const gradeTotals = new Map<string, number>()
    const versionTotals = new Map<string, number>()

    for (const row of rows) {
      // "__none__" 是「没有年级」的桶（非教材同步词表、或标题没写年级）。
      // 用常量而不是空串：空串当 Map 键时容易和 `version ?? ""` 混起来。
      const gradeKey = parseVocabGrade(row.title) ?? VOCAB_GRADE_NONE
      // 未登记的版本 key 统一归并到 OTHER_VERSION，避免筛选栏出现十几个重复的「其他版本」胶囊
      const rawVersion = row.version ?? VOCAB_VERSION_NONE
      const versionKey =
        rawVersion !== VOCAB_VERSION_NONE &&
        rawVersion !== OTHER_VERSION &&
        versionLabel(rawVersion) === OTHER_VERSION_LABEL
          ? OTHER_VERSION
          : rawVersion

      gradeTotals.set(gradeKey, (gradeTotals.get(gradeKey) ?? 0) + 1)
      versionTotals.set(versionKey, (versionTotals.get(versionKey) ?? 0) + 1)

      const bucket = byGrade.get(gradeKey) ?? new Map<string, number>()
      bucket.set(versionKey, (bucket.get(versionKey) ?? 0) + 1)
      byGrade.set(gradeKey, bucket)
    }

    // 年级按 VOCAB_GRADE_FILTERS 的顺序输出（小学→初中→高中），
    // 没年级的桶排在最后。
    const grades = VOCAB_GRADE_FILTERS.filter((g) => (gradeTotals.get(g.key) ?? 0) > 0).map((g) => ({
      key: g.key,
      label: g.label,
      count: gradeTotals.get(g.key) ?? 0,
    }))
    const ungraded = gradeTotals.get(VOCAB_GRADE_NONE) ?? 0
    if (ungraded > 0) grades.push({ key: VOCAB_GRADE_NONE, label: "未分年级", count: ungraded })

    // 版本：先列已知版本（顺序跟 TEXTBOOK_VERSIONS 一致），再「其他版本」，
    // 最后「未标版本」（非同步词表就落在这）。
    const versions = [...versionTotals.entries()]
      .filter(([key]) => key !== VOCAB_VERSION_NONE)
      .map(([key, count]) => ({
        key,
        // 未登记的版本 key 直接显示原值，总比显示空白好排查。
        label: key === OTHER_VERSION ? OTHER_VERSION_LABEL : versionLabel(key) || key,
        count,
      }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "zh-Hans-CN"))
    const noVersion = versionTotals.get(VOCAB_VERSION_NONE) ?? 0
    if (noVersion > 0) versions.push({ key: VOCAB_VERSION_NONE, label: "未标版本", count: noVersion })

    return NextResponse.json({
      grades,
      versions,
      // 前端据「当前选了哪个年级」把版本收窄到真正有书的那些
      byGrade: Object.fromEntries(
        [...byGrade.entries()].map(([g, bucket]) => [g, Object.fromEntries(bucket)]),
      ),
      total: rows.length,
    })
  } catch (err) {
    console.error("[vocab-facets]", err)
    return NextResponse.json({ grades: [], versions: [], byGrade: {}, total: 0 })
  }
}
