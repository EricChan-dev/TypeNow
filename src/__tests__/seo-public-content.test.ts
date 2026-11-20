import { describe, expect, it } from "vitest"
import { breadcrumbJsonLd, canonicalUrl, faqJsonLd, SITE_URL } from "@/lib/seo"
import { buildLlmsTxt } from "@/lib/llms-txt"
import { GUIDES, getGuide } from "@/lib/guide-content"
import { SENTENCES_PER_SCENE, sceneCourseFilter } from "@/lib/public-content"
import { BRAND } from "@/lib/brand"
import { SCENES } from "@/types"
import sitemap from "@/app/sitemap"

/**
 * 线1 SEO/GEO 基建的纯函数测试（feat/promo-seo-geo-partner）。
 *
 * 只测不依赖 DB 的部分：JSON-LD 形状、场景映射覆盖、指南内容红线、
 * llms.txt 口径、sitemap 收录范围。getSceneContent 的 SQL 行为不在这里测
 * —— 它对 DB 的契约是「失败返回 null」而不是「返回什么」，值得测的是
 * 降级语义，但那需要 mock drizzle 链，收益低；由 build 与预发冒烟覆盖。
 */

describe("lib/seo", () => {
  it("canonicalUrl 拼出规范域名绝对 URL，缺斜杠自动补", () => {
    expect(canonicalUrl("/scenes/daily")).toBe("https://miaoxueshe.cn/scenes/daily")
    expect(canonicalUrl("guides/cet-translation")).toBe("https://miaoxueshe.cn/guides/cet-translation")
    expect(canonicalUrl("/")).toBe("https://miaoxueshe.cn/")
  })

  it("breadcrumbJsonLd 输出 BreadcrumbList，末项（当前页）省略 item", () => {
    const ld = breadcrumbJsonLd([
      { name: "首页", path: "/" },
      { name: "日常英语句子" },
    ])
    expect(ld["@context"]).toBe("https://schema.org")
    expect(ld["@type"]).toBe("BreadcrumbList")
    const items = ld.itemListElement as Array<Record<string, unknown>>
    expect(items).toHaveLength(2)
    expect(items[0]).toMatchObject({ "@type": "ListItem", position: 1, name: "首页", item: canonicalUrl("/") })
    // 当前页只有 name，没有 item —— Google 建议的省略式
    expect(items[1]).toEqual({ "@type": "ListItem", position: 2, name: "日常英语句子" })
  })

  it("faqJsonLd 把 q/a 映射为 Question/Answer 结构", () => {
    const ld = faqJsonLd([
      { q: "免费能用多少？", a: "每天 30 分钟。" },
      { q: "怎么练？", a: "看中文敲英文。" },
    ])
    expect(ld["@type"]).toBe("FAQPage")
    const entities = ld.mainEntity as Array<Record<string, unknown>>
    expect(entities).toHaveLength(2)
    expect(entities[0]).toEqual({
      "@type": "Question",
      name: "免费能用多少？",
      acceptedAnswer: { "@type": "Answer", text: "每天 30 分钟。" },
    })
  })
})

describe("lib/public-content 场景映射", () => {
  it("映射覆盖 SCENES 的全部 key，不多不少", () => {
    for (const scene of SCENES) {
      expect(sceneCourseFilter(scene.key), `场景 ${scene.key} 缺少课程映射`).not.toBeNull()
    }
    expect(sceneCourseFilter("nonexistent")).toBeNull()
  })

  it("五个实用场景映射到 practical 的子分类，考试场景覆盖整个 exam_prep", () => {
    expect(sceneCourseFilter("daily")).toEqual({
      categoryKey: "practical",
      subCategoryKeys: ["daily_oral"],
    })
    expect(sceneCourseFilter("exam")).toEqual({ categoryKey: "exam_prep" })
  })

  it("每个场景页展示 20 句", () => {
    expect(SENTENCES_PER_SCENE).toBe(20)
  })
})

describe("lib/guide-content 指南内容", () => {
  it("slug 白名单：已知 slug 能取到，未知返回 undefined", () => {
    expect(GUIDES.map((g) => g.slug)).toEqual([
      "translation-practice",
      "cet-translation",
      "typing-english",
    ])
    expect(getGuide("cet-translation")).toBeDefined()
    expect(getGuide("not-a-guide")).toBeUndefined()
  })

  it("每篇指南结构完整：≥3 节、≥2 条 FAQ、摘要长度在 40–100 字", () => {
    for (const guide of GUIDES) {
      expect(guide.sections.length, guide.slug).toBeGreaterThanOrEqual(3)
      expect(guide.faqs.length, guide.slug).toBeGreaterThanOrEqual(2)
      expect(guide.readingMinutes, guide.slug).toBeGreaterThanOrEqual(3)
      expect(guide.description.length, guide.slug).toBeGreaterThanOrEqual(40)
      expect(guide.description.length, guide.slug).toBeLessThanOrEqual(100)
    }
  })

  it("内容红线：指南正文不出现英文品牌名（用户要求不宣传 TypeNow）", () => {
    expect(JSON.stringify(GUIDES)).not.toMatch(/typenow/i)
  })
})

describe("lib/llms-txt", () => {
  const txt = buildLlmsTxt()

  it("以品牌名开头，列出全部场景页与指南页的绝对 URL", () => {
    expect(txt).toContain(`# ${BRAND.nameZh}`)
    for (const scene of SCENES) {
      expect(txt).toContain(canonicalUrl(`/scenes/${scene.key}`))
    }
    for (const guide of GUIDES) {
      expect(txt).toContain(canonicalUrl(`/guides/${guide.slug}`))
    }
    expect(txt).toContain(canonicalUrl("/features"))
  })

  it("定价与免费口径齐全（¥29/¥199/¥699、免费 30 分钟），口径与落地页一致", () => {
    expect(txt).toContain("¥29/月")
    expect(txt).toContain("¥199/年")
    expect(txt).toContain("¥699")
    expect(txt).toContain("免费练习 30 分钟")
    // 课程库口径与落地页 COURSE_SNAPSHOT 同源（700+ 门）
    expect(txt).toContain("700+ 门课程")
  })
})

describe("app/sitemap", () => {
  const urls = sitemap().map((entry) => entry.url)

  it("收录全部场景页与指南页", () => {
    for (const scene of SCENES) {
      expect(urls).toContain(`${SITE_URL}/scenes/${scene.key}`)
    }
    for (const guide of GUIDES) {
      expect(urls).toContain(`${SITE_URL}/guides/${guide.slug}`)
    }
  })

  it("全部是本站绝对 URL，且不含私有路径", () => {
    expect(urls.every((u) => u.startsWith(SITE_URL))).toBe(true)
    expect(urls.some((u) => u.includes("/practice") || u.includes("/home"))).toBe(false)
  })
})
