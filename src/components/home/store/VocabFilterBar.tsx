"use client"

import { useMemo } from "react"
import { cn } from "@/lib/utils"

export interface VocabFacetOption {
  key: string
  label: string
  count: number
}

export interface VocabFacets {
  grades: VocabFacetOption[]
  versions: VocabFacetOption[]
  /** gradeKey → versionKey → count（含 `__none__` 桶） */
  byGrade: Record<string, Record<string, number>>
  total: number
}

interface VocabFilterBarProps {
  facets: VocabFacets | null
  /** 选中的年级 key；null = 全部 */
  grade: string | null
  /** 选中的教材版本 key；null = 全部 */
  version: string | null
  onGradeChange: (key: string | null) => void
  onVersionChange: (key: string | null) => void
}

/**
 * 单词课专用的「年级 / 教材版本」筛选栏。
 *
 * ── 为什么不复用 CourseTabs ────────────────────────────────────────────────
 *
 * `CourseTabs` 是「一级分类 / 子分类」两级标签，数据来自
 * `/api/courses/counts`；而单词课的分类已经被页面钉死
 * （`/home/vocab` 传 `initialCategoryKey="vocabulary"`），能切的只剩
 * 年级与版本这两个**正交**维度。做成两排小胶囊，比塞进分类标签里
 * 更不容易让人以为「点下去会离开单词课」。
 *
 * ── 版本为什么要跟着年级收窄 ────────────────────────────────────────────────
 *
 * 生产数据里版本分布很不均（人教版 27 本、教科版 1 本），而且
 * 「北师大版」没有一年级、「北京版」没有高中。固定列出全部版本会让用户
 * 选到一个空列表 —— 那比少一个选项糟得多（同样的取舍见
 * `api/courses/textbook-facets` 顶部注释）。所以选中年级后，版本行只显示
 * 该年级下真有书的版本；换年级时若当前版本不存在，父组件负责清掉它。
 */
export function VocabFilterBar({
  facets,
  grade,
  version,
  onGradeChange,
  onVersionChange,
}: VocabFilterBarProps) {
  const versions = useMemo(() => {
    if (!facets) return []
    // 没选年级 → 全量版本；选了 → 只看该年级桶里 count>0 的版本。
    if (!grade) return facets.versions
    const bucket = facets.byGrade[grade] ?? {}
    return facets.versions.filter((v) => (bucket[v.key] ?? 0) > 0).map((v) => ({
      ...v,
      count: bucket[v.key] ?? 0,
    }))
  }, [facets, grade])

  // facets 还没到（首屏 / 接口失败）时整块不渲染：筛选栏闪一下就消失，
  // 比晚 200ms 出现更难受；而它缺席时列表照常可用。
  if (!facets || facets.grades.length === 0) return null

  const chip = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-3 py-1 text-[13px] transition-colors",
      active
        ? "border-[var(--accent,#2563eb)] bg-[var(--accent,#2563eb)] font-semibold text-white"
        : "border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground",
    )

  const count = (n: number, active: boolean) => (
    <b className={cn("text-[11px] font-medium", active ? "text-white/75" : "text-muted-foreground/70")}>{n}</b>
  )

  return (
    <div className="maxWidth">
      <div className="flex flex-col gap-2 py-2.5">
        <div
          className="flex flex-wrap items-center gap-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:scrollbar-none max-md:pb-1 touch-pan-x"
          style={{ touchAction: "pan-x pan-y" }}
        >
          <span className="mr-1 shrink-0 text-[13px] font-semibold text-muted-foreground">年级</span>
          <button type="button" className={chip(!grade)} onClick={() => onGradeChange(null)}>
            全部
          </button>
          {facets.grades.map((g) => {
            const active = grade === g.key
            return (
              <button
                key={g.key}
                type="button"
                className={chip(active)}
                onClick={() => onGradeChange(active ? null : g.key)}
              >
                {g.label}
                {count(g.count, active)}
              </button>
            )
          })}
        </div>
        {versions.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:scrollbar-none max-md:pb-1 touch-pan-x"
            style={{ touchAction: "pan-x pan-y" }}
          >
            <span className="mr-1 shrink-0 text-[13px] font-semibold text-muted-foreground">教材</span>
            <button type="button" className={chip(!version)} onClick={() => onVersionChange(null)}>
              全部
            </button>
            {versions.map((v) => {
              const active = version === v.key
              return (
                <button
                  key={v.key}
                  type="button"
                  className={chip(active)}
                  onClick={() => onVersionChange(active ? null : v.key)}
                >
                  {v.label}
                  {count(v.count, active)}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
