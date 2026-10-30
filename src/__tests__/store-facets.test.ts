import { describe, expect, it } from "vitest"
import { buildStoreFacets, type StoreFacetRow } from "@/lib/store-facets"
import { COURSE_CATEGORIES, type CourseCategory } from "@/types/course"

/**
 * 造一个更小的分类表。
 *
 * 刻意不用真实的 COURSE_CATEGORIES：那个表有 6 个分类 46 个子分类，
 * 用它写断言会让「某个数字从哪来」变得难查。结构（含 "all" 空壳）保持一致。
 */
const CATS: CourseCategory[] = [
  { key: "all", label: "全部课程", subCategories: [] },
  {
    key: "graded_reading",
    label: "分级阅读",
    subCategories: [
      { key: "raz", label: "RAZ" },
      { key: "lets_go", label: "Let's Go" },
    ],
  },
  {
    key: "exam_prep",
    label: "应试考试",
    subCategories: [{ key: "cet_4_6", label: "大学四六级" }],
  },
]

const row = (
  categoryKey: string | null,
  subCategoryKey: string | null,
  count: number,
): StoreFacetRow => ({ categoryKey, subCategoryKey, count })

describe("buildStoreFacets 装配", () => {
  it("总数 = 各分类之和，分类内子分类之和也等于分类数", () => {
    const f = buildStoreFacets(
      [row("graded_reading", "raz", 7), row("graded_reading", "lets_go", 7), row("exam_prep", "cet_4_6", 23)],
      CATS,
    )

    expect(f.total).toBe(37)
    expect(f.categorized).toBe(37)
    expect(f.uncategorized).toBe(0)
    // 「全部课程」在 total 里，不在 categories 里
    expect(f.categories.map((c) => c.key)).toEqual(["graded_reading", "exam_prep"])

    const graded = f.categories[0]
    expect(graded.count).toBe(14)
    expect(graded.subCategories.reduce((s, x) => s + x.count, 0)).toBe(graded.count)
  })

  it("未分类课程（category_key IS NULL）只计入 total，不摊派给任何分类", () => {
    const f = buildStoreFacets(
      [row("graded_reading", "raz", 7), row(null, null, 11)],
      CATS,
    )

    expect(f.total).toBe(18)
    expect(f.categorized).toBe(7)
    // 这个差额必须显式暴露：否则「总数比各分类之和多」会被当成算错
    expect(f.uncategorized).toBe(11)
    expect(f.categories.reduce((s, c) => s + c.count, 0)).toBe(7)
  })

  it("分类存在但子分类为 NULL 的课程计入该分类，不进任何子分类", () => {
    const f = buildStoreFacets([row("exam_prep", null, 3), row("exam_prep", "cet_4_6", 23)], CATS)

    const exam = f.categories.find((c) => c.key === "exam_prep")!
    expect(exam.count).toBe(26)
    expect(exam.subCategories).toEqual([{ key: "cet_4_6", label: "大学四六级", count: 23 }])
    // 26 与 23 的差额是「没归子类」的 3 门 —— 这是真实数据（生产库 exam_prep 有 3 门）
    expect(exam.count - exam.subCategories.reduce((s, x) => s + x.count, 0)).toBe(3)
  })

  it("没有课程的子分类仍返回 count=0（标签行位置保持稳定）", () => {
    const f = buildStoreFacets([row("graded_reading", "raz", 7)], CATS)

    expect(f.categories[0].subCategories).toEqual([
      { key: "raz", label: "RAZ", count: 7 },
      { key: "lets_go", label: "Let's Go", count: 0 },
    ])
  })

  it("分类表里没有的 category_key 不计入任何标签，但仍在 total 里（差额可见）", () => {
    const f = buildStoreFacets([row("graded_reading", "raz", 7), row("__legacy__", null, 5)], CATS)

    expect(f.total).toBe(12)
    expect(f.categorized).toBe(7)
    expect(f.uncategorized).toBe(5)
    expect(f.categories.every((c) => c.key !== "__legacy__")).toBe(true)
  })

  it("子分类 key 串到别的分类下不会互相污染", () => {
    // 假设两个分类都有一个叫 shared 的子分类（当前 COURSE_CATEGORIES 没有，
    // 但这是「用 category/sub 做复合键」这个决定的防线）
    const cats: CourseCategory[] = [
      { key: "all", label: "全部课程", subCategories: [] },
      { key: "a", label: "A", subCategories: [{ key: "shared", label: "共用" }] },
      { key: "b", label: "B", subCategories: [{ key: "shared", label: "共用" }] },
    ]
    const f = buildStoreFacets([row("a", "shared", 4), row("b", "shared", 6)], cats)

    expect(f.categories[0].subCategories[0].count).toBe(4)
    expect(f.categories[1].subCategories[0].count).toBe(6)
  })

  it("空结果返回全 0，且每个分类 / 子分类依旧存在", () => {
    const f = buildStoreFacets([], CATS)

    expect(f.total).toBe(0)
    expect(f.categories.map((c) => c.count)).toEqual([0, 0])
    expect(f.categories[0].subCategories.map((s) => s.count)).toEqual([0, 0])
  })

  it("count 是字符串或 0 行时不污染结果（MySQL count(*) 可能以字符串回来）", () => {
    const f = buildStoreFacets(
      [
        { categoryKey: "graded_reading", subCategoryKey: "raz", count: "7" as unknown as number },
        row("graded_reading", "lets_go", 0),
      ],
      CATS,
    )

    expect(f.total).toBe(7)
    expect(f.categories[0].subCategories[0].count).toBe(7)
    expect(f.categories[0].subCategories[1].count).toBe(0)
  })

  it("空串 category_key 按未分类处理（不是有效的分类标签）", () => {
    const f = buildStoreFacets([row("", "", 3)], CATS)

    expect(f.total).toBe(3)
    expect(f.categorized).toBe(0)
    expect(f.uncategorized).toBe(3)
  })
})

describe("buildStoreFacets 与真实分类表对齐", () => {
  it("真实 COURSE_CATEGORIES 的每个分类都有子分类，且都不与 all 重复", () => {
    const f = buildStoreFacets([], COURSE_CATEGORIES)

    expect(f.categories.every((c) => c.key !== "all")).toBe(true)
    expect(f.categories.map((c) => c.key)).toEqual([
      "beginner",
      "vocabulary",
      "graded_reading",
      "school_sync",
      "exam_prep",
      "practical",
    ])
    // 标签必须原样来自 COURSE_CATEGORIES —— 前台显示的文案不能在这里被改写
    for (const cat of f.categories) {
      const src = COURSE_CATEGORIES.find((c) => c.key === cat.key)!
      expect(cat.label).toBe(src.label)
      expect(cat.subCategories.map((s) => s.key)).toEqual(src.subCategories.map((s) => s.key))
      expect(cat.subCategories.map((s) => s.label)).toEqual(src.subCategories.map((s) => s.label))
    }
  })

  it("新分类计入总数且不再计入原分类", () => {
    const f = buildStoreFacets(
      [row("beginner", "pronunciation", 2), row("vocabulary", "exam_vocab", 3), row("exam_prep", "cet_4_6", 4)],
      COURSE_CATEGORIES,
    )

    expect(f.total).toBe(9)
    expect(f.uncategorized).toBe(0)
    expect(f.categories.find((c) => c.key === "beginner")?.count).toBe(2)
    expect(f.categories.find((c) => c.key === "vocabulary")?.count).toBe(3)
    expect(f.categories.find((c) => c.key === "exam_prep")?.count).toBe(4)
  })
})

describe("buildStoreFacets 课型轴（视频课，日后还有音频课）", () => {
  it("byType 单独聚合课型，同时不改变分类口径与总数", () => {
    const f = buildStoreFacets(
      [
        { categoryKey: "graded_reading", subCategoryKey: "raz", contentType: "text", count: 7 },
        { categoryKey: "animation", subCategoryKey: "little_fox", contentType: "video", count: 2 },
      ],
      CATS,
    )

    // 课型是与分类正交的另一种切法：total 仍是各行之和，不会被重复计数
    expect(f.total).toBe(9)
    expect(f.byType).toEqual({ text: 7, video: 2 })
    // animation 不在 CATS 里 → 视频课落在「未分类」，仍不摊派给任何分类标签
    expect(f.categorized).toBe(7)
    expect(f.uncategorized).toBe(2)
    // 「总数 = 各分类之和 + 未分类」恒等式照样成立
    expect(f.categories.reduce((s, c) => s + c.count, 0) + f.uncategorized).toBe(f.total)
  })

  it("没传 contentType 的行按 text 计（老调用方与既有断言不受影响）", () => {
    const f = buildStoreFacets([row("exam_prep", "cet_4_6", 3)], CATS)
    expect(f.byType).toEqual({ text: 3 })
  })

  it("没有分类的视频课也要算进 byType.video", () => {
    const f = buildStoreFacets(
      [{ categoryKey: null, subCategoryKey: null, contentType: "video", count: 2 }],
      CATS,
    )

    expect(f.byType.video).toBe(2)
    expect(f.uncategorized).toBe(2)
  })
})
