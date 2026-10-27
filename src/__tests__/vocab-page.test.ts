import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 单词仓库（/home/vocab）的呈现口径。
 *
 * 用户原话（2026-10-27）：「单词仓库只显示背单词下的内容，不要上面那个筛选栏」。
 * 拆成两条契约，各锁一处：
 *
 *   1. **只显示背单词下的内容** —— 分类钉死在一级分类 `vocabulary`，且**不能**
 *      再钉子分类。此前钉的是 `school_vocab`（中小学词汇 38 本），导致同样属于
 *      背单词的考试词表（exam_vocab 56 本）、基础词汇（basic_vocab 15 本）、
 *      实用词汇（practical_vocab 9 本）在单词仓库里压根见不到。
 *   2. **不要筛选栏** —— 分类由页面本身钉死，顶上的两级分类栏放在这里既切不走
 *      （切走就不是单词仓库了）又白占首屏，整块不渲染。
 *
 * 组件依赖 DOM（fetch / IntersectionObserver），node 环境跑不起来，沿用仓库
 * 既有做法：用源码文本断言锁住这两处接线，免得后续重构静默改回去。
 */
const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("单词仓库只呈现背单词下的内容", () => {
  it("页面把一级分类钉在 vocabulary，并且不再钉子分类", () => {
    const page = read("src/app/home/vocab/page.tsx")
    expect(page).toContain('initialCategoryKey="vocabulary"')
    // 子分类钉子会让考试词表 / 基础词汇 / 实用词汇从这一页消失
    expect(page).not.toContain("initialSubCategoryKey")
  })

  it("页面要求隐去顶部筛选栏", () => {
    const page = read("src/app/home/vocab/page.tsx")
    expect(page).toContain("hideFilterBar")
  })

  it("StoreClient 默认仍渲染分类栏，只有显式传入才隐藏（广场不受影响）", () => {
    const client = read("src/components/home/store/StoreClient.tsx")
    expect(client).toContain("hideFilterBar = false")
    // 整块 CourseTabs 包在 !hideFilterBar 里
    expect(client).toMatch(/\{!hideFilterBar && \(/)
    // 栏不渲染时「各分类命中数」没有消费者，不该再打 /api/courses/counts
    expect(client).toMatch(/if \(hideFilterBar\) return/)
  })
})
