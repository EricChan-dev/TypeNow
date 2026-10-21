/**
 * 知识库（批次 D）纯函数与源码标记测试。
 *
 * validateKnowledgeContent 是 AI 生成与 admin 手工编辑共用的写入门禁：
 * 它一旦漏判，公开页就会渲染出空卡片或半截段落。这里把每个非法分支钉死，
 * 同时用源码标记守住「公开页只读 published」「脚本只产草稿」这两条红线。
 */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { validateKnowledgeContent } from "@/lib/knowledge-content"

const ok = (raw: unknown) => {
  const r = validateKnowledgeContent(raw)
  expect(r.ok).toBe(true)
  return r.ok ? r.sections : []
}
const fail = (raw: unknown) => {
  const r = validateKnowledgeContent(raw)
  expect(r.ok).toBe(false)
  return r.ok ? "" : r.error
}

describe("validateKnowledgeContent：合法输入", () => {
  it("段落/例句/小贴士三种内容各自都能单独成节", () => {
    const sections = ok([
      { heading: "什么是时态", paragraphs: ["时态是动词的形式变化。"] },
      { example: { en: "I go to school.", zh: "我去上学。" } },
      { tip: "先记一般现在时。" },
    ])
    expect(sections).toHaveLength(3)
    expect(sections[0].heading).toBe("什么是时态")
    expect(sections[1].example).toEqual({ en: "I go to school.", zh: "我去上学。" })
    expect(sections[2].tip).toBe("先记一般现在时。")
  })

  it("首尾空白被 trim；纯空白段落被丢掉", () => {
    const sections = ok([{ paragraphs: ["  第一段  ", "   ", "第二段"] }])
    expect(sections[0].paragraphs).toEqual(["第一段", "第二段"])
  })

  it("空白 heading / tip 不会留下空字段", () => {
    const sections = ok([{ heading: "   ", tip: "  ", paragraphs: ["有内容"] }])
    expect(sections[0].heading).toBeUndefined()
    expect(sections[0].tip).toBeUndefined()
  })
})

describe("validateKnowledgeContent：非法输入", () => {
  it("非数组 / 空数组", () => {
    expect(fail("hello")).toContain("必须是数组")
    expect(fail({})).toContain("必须是数组")
    expect(fail([])).toContain("至少要有 1 节")
  })

  it("超过 80 节", () => {
    const many = Array.from({ length: 81 }, () => ({ tip: "x" }))
    expect(fail(many)).toContain("最多 80 节")
  })

  it("空节：只有 heading 也算空", () => {
    expect(fail([{ heading: "光有个标题" }])).toContain("没有任何内容")
    expect(fail([{ paragraphs: ["  "] }])).toContain("没有任何内容")
  })

  it("例句缺 en 或缺 zh", () => {
    expect(fail([{ example: { en: "", zh: "中文" } }])).toContain("缺少英文")
    expect(fail([{ example: { en: "hello", zh: "" } }])).toContain("缺少中文")
    expect(fail([{ example: "hello" }])).toContain("应为 { en, zh } 对象")
  })

  it("超长：段落 >500、例句英文 >500、例句中文 >200、小贴士 >200、小标题 >200", () => {
    expect(fail([{ paragraphs: ["字".repeat(501)] }])).toContain("超过 500 字")
    expect(fail([{ example: { en: "a".repeat(501), zh: "中" } }])).toContain("超过 500 字符")
    expect(fail([{ example: { en: "a", zh: "中".repeat(201) } }])).toContain("超过 200 字")
    expect(fail([{ tip: "字".repeat(201) }])).toContain("超过 200 字")
    expect(fail([{ heading: "字".repeat(201), tip: "x" }])).toContain("超过 200 字")
  })

  it("类型错误：段落不是数组、段落项不是文本", () => {
    expect(fail([{ paragraphs: "一段话" }])).toContain("应为文本数组")
    expect(fail([{ paragraphs: [123] }])).toContain("应为文本")
    expect(fail([{ heading: 1, tip: "x" }])).toContain("小标题应为文本")
  })

  it("错误信息带节序号，便于编辑者定位", () => {
    expect(fail([{ tip: "ok" }, { tip: "x".repeat(201) }])).toContain("第 2 节")
  })
})

describe("知识库源码标记：公开与写入的红线", () => {
  const read = (p: string) => readFileSync(p, "utf8")

  it("00047 迁移建表并明示需要手动执行", () => {
    const sql = read("db/migrations/00047_knowledge_lessons.sql")
    expect(sql).toContain("knowledge_lessons")
    expect(sql).toContain("是否需要手动执行：需要")
    expect(sql).toContain("uk_kl_channel_slug")
    expect(sql).toContain("idx_kl_channel")
  })

  it("schema 的 content 带 KnowledgeSection[] 类型", () => {
    const schema = read("src/lib/db/schema.ts")
    expect(schema).toMatch(/content: json\("content"\)\.\$type<KnowledgeSection\[\]>\(\)/)
    expect(schema).toMatch(/status: mysqlEnum\("status", \["draft", "published"\]\)/)
  })
})
