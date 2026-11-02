/**
 * 孵化间的纯逻辑：档位判定、文本指纹、质量关卡。
 *
 * 这三块都是"改坏了看不出来"的类型：
 *   · 档位口径写错 → 免费用户能进（要钱的漏洞）或会员进不去（投诉）；
 *   · 指纹写错 → 缓存永不命中（白烧钱）或者误命中（把别人的课当成自己的）；
 *   · 关卡阈值写错 → 质量差的课能上架。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { canUseStudio } from "@/lib/studio-tier"
import {
  checkStudioDraft,
  chunkStudioText,
  dedupeSentences,
  extractStudioSentences,
  isStudioDraftReady,
  normalizeStudioText,
  studioTextHash,
  type StudioSentence,
} from "@/lib/studio"
import {
  STUDIO_RIGHTS_BASES,
  STUDIO_RIGHTS_LABELS,
  isStudioRightsBasis,
  validateStudioRights,
} from "@/lib/studio-rights"

function makeSentence(n: number, withWords = true): StudioSentence {
  return {
    english: `This is sentence number ${n} for testing the studio gate.`,
    chinese: `这是用来测试孵化间关卡的第 ${n} 句。`,
    difficulty: 1,
    words: withWords
      ? [
          { english: "This", chinese: "这", phonetic: "/ðɪs/", pos: "代词" },
          { english: "sentence", chinese: "句子", phonetic: "/ˈsentəns/", pos: "名词" },
        ]
      : [],
  }
}

describe("canUseStudio", () => {
  it("付费档位放行", () => {
    for (const tier of ["monthly", "quarterly", "yearly", "partner"]) {
      expect(canUseStudio(tier)).toBe(true)
    }
  })

  it("免费与体验档位不放行", () => {
    expect(canUseStudio("free")).toBe(false)
    expect(canUseStudio("trial")).toBe(false)
    expect(canUseStudio(null)).toBe(false)
    expect(canUseStudio(undefined)).toBe(false)
    expect(canUseStudio("")).toBe(false)
  })
})

describe("文本归一化与指纹", () => {
  it("换行与 BOM 不影响指纹", () => {
    const a = "\uFEFFHello world.\r\nSecond line."
    const b = "Hello world.\nSecond line."
    expect(studioTextHash(a)).toBe(studioTextHash(b))
  })

  it("内容不同则指纹不同", () => {
    expect(studioTextHash("hello")).not.toBe(studioTextHash("hello!"))
  })

  it("连续空行压成一个", () => {
    expect(normalizeStudioText("a\n\n\n\nb")).toBe("a\n\nb")
  })

  it("按段落切分且不丢内容", () => {
    const long = Array.from({ length: 40 }, (_, i) => `Line ${i} of the material.`).join("\n")
    const chunks = chunkStudioText(long, 200)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join("\n").replace(/\s+/g, " ").trim()).toBe(
      long.replace(/\s+/g, " ").trim(),
    )
  })
})

describe("extractStudioSentences", () => {
  it("能剥掉 markdown 围栏", () => {
    const raw = '```json\n[{"english":"Hi there.","chinese":"你好。","difficulty":1,"words":[]}]\n```'
    const out = extractStudioSentences(raw)
    expect(out).toHaveLength(1)
    expect(out[0].english).toBe("Hi there.")
  })

  it("缺中英文的条目被丢掉", () => {
    const raw = '[{"english":"","chinese":"中文"},{"english":"Ok.","chinese":""},{"english":"Fine.","chinese":"好的。"}]'
    expect(extractStudioSentences(raw)).toHaveLength(1)
  })

  it("不是数组时报错", () => {
    expect(() => extractStudioSentences('{"english":"x"}')).toThrow()
  })
})

describe("dedupeSentences", () => {
  it("同句不同标点视为重复", () => {
    const list: StudioSentence[] = [
      { english: "Hello world", chinese: "a", difficulty: 1, words: [] },
      { english: "hello world.", chinese: "b", difficulty: 1, words: [] },
    ]
    expect(dedupeSentences(list)).toHaveLength(1)
  })
})

describe("质量关卡", () => {
  it("10 句齐全时全绿", () => {
    const list = Array.from({ length: 12 }, (_, i) => makeSentence(i + 1))
    expect(isStudioDraftReady(list)).toBe(true)
  })

  it("句子太少不通过", () => {
    const list = Array.from({ length: 3 }, (_, i) => makeSentence(i + 1))
    const count = checkStudioDraft(list).find((c) => c.id === "count")
    expect(count?.ok).toBe(false)
    expect(isStudioDraftReady(list)).toBe(false)
  })

  it("没有词表不通过（练习页逐词判题依赖它）", () => {
    const list = Array.from({ length: 12 }, (_, i) => makeSentence(i + 1, false))
    expect(checkStudioDraft(list).find((c) => c.id === "words")?.ok).toBe(false)
  })

  it("中文里混英文不通过（AI 漏译的典型症状）", () => {
    const list = Array.from({ length: 12 }, (_, i) => makeSentence(i + 1))
    list[0].chinese = "This is 没翻译的中文"
    expect(checkStudioDraft(list).find((c) => c.id === "leak")?.ok).toBe(false)
  })
})

/**
 * 版权声明闸门（设计稿 §9.1）。
 *
 * 这条闸门一旦漏，整套版权设计就是摆设：不勾选也能建项目，等于我们替用户
 * 承认了他没承认过的事。所以单独测，且测的是**精确语义**（`=== true`），
 * 不是"字段有值就行"。
 */
describe("validateStudioRights", () => {
  it("缺勾选一律拒绝 —— 只给依据不算声明", () => {
    expect(validateStudioRights({ rightsBasis: "self" })).toBe("请先勾选版权声明")
    expect(validateStudioRights({ rightsBasis: "self", rightsClaimed: false })).toBe(
      "请先勾选版权声明",
    )
  })

  it("勾选了但没选依据 → 拒绝", () => {
    expect(validateStudioRights({ rightsClaimed: true })).toBe("请选择版权依据")
    expect(validateStudioRights({ rightsClaimed: true, rightsBasis: "" })).toBe("请选择版权依据")
  })

  it("只认显式 true：on / 1 / true 这些表单常见值都不算勾过", () => {
    for (const fake of ["on", "true", "1", 1, "yes", {}]) {
      expect(validateStudioRights({ rightsBasis: "self", rightsClaimed: fake })).toBe(
        "请先勾选版权声明",
      )
    }
  })

  it("三种合法依据 + 显式勾选 → 放行", () => {
    for (const basis of STUDIO_RIGHTS_BASES) {
      expect(validateStudioRights({ rightsBasis: basis, rightsClaimed: true })).toBeUndefined()
    }
  })

  it("未知依据被拒（不能把任意字符串写进枚举列）", () => {
    expect(validateStudioRights({ rightsBasis: "borrowed", rightsClaimed: true })).toBe(
      "请选择版权依据",
    )
    expect(isStudioRightsBasis("borrowed")).toBe(false)
    expect(isStudioRightsBasis("licensed")).toBe(true)
  })

  it("文案与枚举一一对应，没有漏文案的选项", () => {
    for (const basis of STUDIO_RIGHTS_BASES) {
      expect(STUDIO_RIGHTS_LABELS[basis].trim().length).toBeGreaterThan(0)
    }
  })
})

/**
 * 合规相关的源码级守卫（node 环境没有 DOM/DB，只能断源码）。
 *
 * 这几条对应设计稿 §9 的三件事，任何一条被"顺手重构"掉都会静默失去保护，
 * 而它们的失效在功能上看不出来 —— 正是最该被测试盯住的那类改动。
 */
describe("§9 合规实现未丢失", () => {
  const root = process.cwd()
  const read = (f: string) => fs.readFileSync(path.join(root, f), "utf8")

  it("建项目接口在调 LLM 之前就卡版权声明", () => {
    const src = read("src/app/api/studio/projects/route.ts")
    const gate = src.indexOf("validateStudioRights")
    // 解析入口（LLM）必须在闸门之后，否则等于先解析再补手续
    const parse = src.indexOf("parseStudioMaterial")
    expect(gate).toBeGreaterThan(-1)
    expect(parse).toBeGreaterThan(-1)
    expect(gate).toBeLessThan(parse)
    expect(src).toContain("rights_required")
    // 落库要留下声明痕迹
    expect(src).toContain("rightsClaimedAt")
  })

  it("投稿课不进视频货架（source='user' 被排除）", () => {
    expect(read("src/app/home/animation/page.tsx")).toContain("officialCourseOnly()")
  })

  it("课程详情页 noindex，sitemap 里没有 /home 课程 URL", () => {
    expect(read("src/app/home/courses/[courseId]/page.tsx")).toContain("index: false")
    const sitemap = read("src/app/sitemap.ts")
    expect(sitemap).not.toContain("/home/courses")
    // 兜底：sitemap 里任何 /home 前缀的 URL 都不该出现
    expect(sitemap).not.toMatch(/SITE_URL}\/home/)
  })

  it("后台能一键下架：课程下架 + 项目转 archived + 留审计", () => {
    const src = read("src/app/api/admin/studio/[id]/review/route.ts")
    expect(src).toContain('"takedown"')
    expect(src).toContain("isPublished: 0")
    expect(src).toContain("deletedAt: new Date()")
    expect(src).toContain('status: "archived"')
    expect(src).toContain("takenDownAt")
    expect(src).toContain('action: "takedown"')
  })
})
