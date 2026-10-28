/**
 * 知识库（批次 D）整体契约测试。
 *
 * validateKnowledgeContent 的纯函数分支在 knowledge-content.test.ts 里逐条钉死了，
 * 这里守的是**跨文件的那几条线**，它们坏掉时不会有任何测试报错、但线上会出问题：
 *   · 频道注册表 6 个 key、其中 2 个走既有页面（不能落库也不能有公开详情页）；
 *   · 公开读路径必须过滤 status='published'（漏了就草稿外泄）；
 *   · admin 写入侧必须有 requireAdmin + 409 slug 冲突 + 422 内容非法；
 *   · 生成脚本必须只有 --apply 才写库、且只产草稿（永远不发布）。
 *
 * 用源码标记而不是起服务：这些是"接线"而不是"算法"，跑起来测成本高得多。
 */
import { readFileSync, existsSync } from "node:fs"
import { describe, expect, it } from "vitest"
import {
  KNOWLEDGE_CHANNELS,
  DB_CHANNEL_KEYS,
  findChannel,
  isDbChannel,
  lessonBadge,
} from "@/lib/knowledge-channels"
import { NAV_GROUPS } from "@/components/home/nav-groups"

const read = (p: string) => readFileSync(p, "utf8")

describe("频道注册表", () => {
  it("恰好 6 个频道，key 不重复", () => {
    expect(KNOWLEDGE_CHANNELS).toHaveLength(6)
    const keys = KNOWLEDGE_CHANNELS.map((c) => c.key)
    expect(new Set(keys).size).toBe(6)
  })

  it("6 个 key 齐全", () => {
    expect(KNOWLEDGE_CHANNELS.map((c) => c.key)).toEqual([
      "phonetics",
      "tenses",
      "grammar",
      "vocabulary",
      "phrases",
      "daily",
    ])
  })

  it("音标 / 16 时态 是 external，其余四个落库", () => {
    const external = KNOWLEDGE_CHANNELS.filter((c) => c.kind === "external")
    expect(external.map((c) => c.key)).toEqual(["phonetics", "tenses"])
    expect(DB_CHANNEL_KEYS).toEqual(["grammar", "vocabulary", "phrases", "daily"])
  })

  it("external 频道必须有 href 且指向真实存在的页面", () => {
    for (const ch of KNOWLEDGE_CHANNELS.filter((c) => c.kind === "external")) {
      expect(ch.href, `${ch.key} 缺 href`).toBeTruthy()
      expect(existsSync(`src/app${ch.href}/page.tsx`), `${ch.href} 没有对应页面`).toBe(true)
    }
  })

  it("每个频道：三特性、非空文案、合法十六进制强调色", () => {
    for (const ch of KNOWLEDGE_CHANNELS) {
      expect(ch.features, ch.key).toHaveLength(3)
      expect(ch.name.length, ch.key).toBeGreaterThan(0)
      expect(ch.enTitle.length, ch.key).toBeGreaterThan(0)
      expect(ch.description.length, ch.key).toBeGreaterThan(10)
      expect(ch.watermark.length, ch.key).toBeGreaterThan(0)
      for (const hex of [ch.accent.fg, ch.accent.iconBg, ch.accent.pillBg, ch.accent.pillFg]) {
        expect(hex, ch.key).toMatch(/^#[0-9a-f]{6}$/i)
      }
    }
  })

  it("findChannel / isDbChannel 行为正确", () => {
    expect(findChannel("grammar")?.name).toBe("核心语法")
    expect(findChannel("nope")).toBeUndefined()
    expect(isDbChannel("grammar")).toBe(true)
    expect(isDbChannel("phonetics")).toBe(false)
  })

  it("lessonBadge：落库频道显示篇数，external 显示固定徽标", () => {
    expect(lessonBadge(findChannel("grammar")!, 7)).toBe("7 篇")
    expect(lessonBadge(findChannel("phonetics")!, 0)).toBe("48 音标")
  })
})

describe("公开读路径只暴露已发布内容", () => {
  const lib = read("src/lib/knowledge-lessons.ts")

  it("列表与详情都按 status='published' 过滤", () => {
    const publishedRefs = lib.match(/eq\(knowledgeLessons\.status,\s*"published"\)/g) ?? []
    expect(publishedRefs.length).toBeGreaterThanOrEqual(3)
  })

  it("详情页查不到 / 校验不过都返回 null（由页面转 notFound）", () => {
    expect(lib).toContain("if (!parsed.ok) return null")
    expect(lib).toContain("if (!row) return null")
  })

  it("external 频道与未知频道在数据层就返回空/空值", () => {
    expect(lib).toContain("if (!db || !isDbChannel(channel)) return []")
    expect(lib).toContain("if (!db || !isDbChannel(channel)) return null")
  })
})

describe("公开页面与接口", () => {
  it("hub 页要登录，且用已发布篇数喂卡片", () => {
    const page = read("src/app/home/knowledge/page.tsx")
    expect(page).toContain("getCurrentUser")
    expect(page).toContain("countPublishedByChannel")
  })

  it("频道页：未知频道 notFound，external 频道 redirect", () => {
    const page = read("src/app/home/knowledge/[channel]/page.tsx")
    expect(page).toContain("notFound()")
    expect(page).toContain("redirect(meta.href")
  })

  it("文章页：未知/external 频道不渲染，未发布 notFound", () => {
    const page = read("src/app/home/knowledge/[channel]/[slug]/page.tsx")
    expect(page).toContain("notFound()")
    expect(page).toContain("getPublishedLesson")
  })

  it("列表接口未知频道 404，external 频道返回空列表", () => {
    const route = read("src/app/api/knowledge/lessons/route.ts")
    expect(route).toContain("unknown_channel")
    expect(route).toContain('{ status: 404 }')
    expect(route).toContain("isDbChannel(channel) ? await listPublishedLessons(channel) : []")
  })

  it("详情接口把各种不存在的理由统一成 404（不泄露草稿是否存在）", () => {
    const route = read("src/app/api/knowledge/lessons/[channel]/[slug]/route.ts")
    expect(route).toContain("not_found")
    expect(route).toContain("isDbChannel(channel)")
  })

  it("hub 客户端在频道卡上给出站内/站外两种目标", () => {
    const client = read("src/components/home/knowledge/KnowledgeHubClient.tsx")
    expect(client).toContain("/home/knowledge/${channel.key}")
    expect(client).toContain("channel.href")
    expect(client).toContain("/home/membership")
  })

  it("阅读页只渲染结构化字段，不假设存在 markdown", () => {
    const client = read("src/components/home/knowledge/KnowledgeLessonClient.tsx")
    expect(client).toContain("section.heading")
    expect(client).toContain("section.paragraphs")
    expect(client).toContain("section.example")
    expect(client).toContain("section.tip")
    expect(client).not.toContain("dangerouslySetInnerHTML")
  })
})

describe("后台写入侧的门禁", () => {
  const list = read("src/app/api/admin/knowledge/route.ts")
  const one = read("src/app/api/admin/knowledge/[id]/route.ts")

  it("两个路由都要 requireAdmin", () => {
    for (const src of [list, one]) {
      expect(src).toContain("requireAdmin")
      expect(src).toContain("if (auth instanceof NextResponse) return auth")
    }
  })

  it("列表与创建：非法内容 422、slug 冲突 409", () => {
    expect(list).toContain('{ status: 422 }')
    expect(list).toContain('{ status: 409 }')
    expect(list).toContain("validateKnowledgeContent")
    expect(list).toContain("ER_DUP_ENTRY")
  })

  it("单条写：同样 422 / 409，并保留 content 省略时沿用旧正文", () => {
    expect(one).toContain('{ status: 422 }')
    expect(one).toContain('{ status: 409 }')
    expect(one).toContain("body.content ?? existing.content")
  })

  it("人工保存一律把 model 记为 human", () => {
    expect(list).toContain('model: "human"')
    expect(one).toContain('model: "human"')
  })

  it("只接受落库频道：external 频道被拒", () => {
    expect(list).toContain("isDbChannel(channelKey)")
    expect(one).toContain("isDbChannel(channelKey)")
  })

  it("写操作留审计", () => {
    expect(list).toContain("logAdminAction")
    expect(one).toContain("logAdminAction")
  })

  it("后台三个页面存在", () => {
    expect(existsSync("src/app/admin/knowledge/page.tsx")).toBe(true)
    expect(existsSync("src/app/admin/knowledge/new/page.tsx")).toBe(true)
    expect(existsSync("src/app/admin/knowledge/[id]/page.tsx")).toBe(true)
  })
})

describe("生成脚本只产草稿", () => {
  const script = read("scripts/generate-knowledge-lessons.ts")

  it("只有 --apply 才真跑，默认干跑", () => {
    expect(script).toContain('args.includes("--apply")')
    expect(script).toContain("if (!APPLY)")
  })

  it("写库状态固定 draft，永不发布", () => {
    expect(script).toContain('status: "draft"')
    expect(script).not.toContain('status: "published"')
  })

  it("按 (channel, slug) 跳过已存在，不覆盖人工内容", () => {
    expect(script).toContain("existingSlugs.has(draft.slug)")
    expect(script).toContain("ER_DUP_ENTRY")
  })

  it("写库前跑同一份内容校验", () => {
    expect(script).toContain("validateKnowledgeContent")
    expect(script).toContain("content.sections")
  })

  it("package.json 有两个入口，默认那个不带 --apply", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> }
    expect(pkg.scripts["kb:generate"]).toBe("tsx scripts/generate-knowledge-lessons.ts")
    expect(pkg.scripts["kb:generate:apply"]).toContain("--apply")
  })
})

describe("导航与迁移", () => {
  it("知识库在④ 查与记组；16 时态不设导航入口（只从知识库频道进）", () => {
    const items = NAV_GROUPS.flat().map((i) => i.key)
    expect(items).toContain("/home/knowledge")
    // 2026-11：音标恢复导航入口（② 课程组「趣学音标」），但知识库的 phonetics
    // 频道仍跳同一页，两个入口并存。16 时态仍只从知识库进。
    expect(items).toContain("/home/phonetics")
    expect(items).not.toContain("/home/tenses")
  })

  it("知识库入口指向真实存在的页面", () => {
    expect(existsSync("src/app/home/knowledge/page.tsx")).toBe(true)
  })

  it("00047 迁移：建表、唯一键、索引、collation 与手动执行声明", () => {
    const sql = read("db/migrations/00047_knowledge_lessons.sql")
    // 本仓库迁移的标识符一律不加反引号（与 00044/00046 一致），这里跟着实际风格断言
    expect(sql).toContain("CREATE TABLE knowledge_lessons (")
    expect(sql).toContain("UNIQUE KEY uk_kl_channel_slug (channel_key, slug)")
    expect(sql).toContain("KEY idx_kl_channel (channel_key, status, sort_order)")
    expect(sql).toContain("COLLATE=utf8mb4_unicode_ci")
    expect(sql).toContain("是否需要手动执行：需要")
  })

  it("schema 里 knowledgeLessons 与迁移列对齐", () => {
    const schema = read("src/lib/db/schema.ts")
    expect(schema).toContain('mysqlTable(\n  "knowledge_lessons"')
    for (const col of [
      'channelKey: varchar("channel_key"',
      'slug: varchar("slug"',
      'title: varchar("title"',
      'summary: varchar("summary"',
      'tags: json("tags")',
      'minutes: int("minutes"',
      'content: json("content")',
      'sortOrder: int("sort_order"',
      'status: mysqlEnum("status"',
      'model: varchar("model"',
    ]) {
      expect(schema, `schema 缺列 ${col}`).toContain(col)
    }
    expect(schema).toContain("export type KnowledgeLesson = typeof knowledgeLessons.$inferSelect")
  })
})
