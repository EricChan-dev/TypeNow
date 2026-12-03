/**
 * 后台管理系统 · 域 B（内容管理全链路）单元与契约测试。
 *
 * 覆盖范围：
 *   1. P0 阻断级修复：
 *      - materials/analyze 返回解析结果 + AI 成本统计 feature 埋点
 *      - 课程新建/编辑/详情/列表 camelCase 对齐、教材版本/年份/课型、缓存失效、空更新保护
 *      - 课时新建/编辑/列表 camelCase 对齐、可搜索课程下拉、无 courseId 按最新排序、escapeLike
 *   2. 课程详情、课时列表三级导航与句子工作台：
 *      - GET /api/admin/courses/[id] 过滤已软删课时（aliveLesson）
 *      - AI 建课进度计算不因 "11/12".includes("1/") 子串碰撞回跳
 *      - 句子工作台写操作检查 res.ok、handleSplit 同步更新列表、最大 sortOrder 递增、未保存提醒、窄屏适配
 *   3. Studio 审核、句子管理、教材导入、素材库、知识库：
 *      - Studio takedown 走 softDeleteCourse 级联软删 + approve 状态机守卫与事务 + 关闭弹窗
 *      - 句子列表回收站切换、搜索提示文案、全库课程/课时信息与工作台链接、缓存降级 aliveSentence
 *      - 教材导入支持 pdf/docx/txt、校验 lessonId 存在并按最大 sortOrder 递增
 *      - 素材库横向滚动、真实分页、防抖搜索、escapeLike、封面上传审计
 *      - 知识库 URL 筛选状态同步、一键发布保留 AI model、表单模板按钮与实时结构预览
 */
import { describe, it, expect, vi, beforeEach } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8")

describe("1. P0 阻断级 Bug 修复契约", () => {
  it("POST /api/admin/materials/analyze 在 try 块末尾返回 allSentences 并记录 AI feature", () => {
    const src = read("src/app/api/admin/materials/analyze/route.ts")
    expect(src).toContain("NextResponse.json({ data: allSentences })")
    expect(src).toContain('feature: "admin_material_analyze"')
  })

  it("课程新建页与独立编辑页消除 snake_case 错配，统一使用 camelCase 并支持版本/年份/课型", () => {
    const newPage = read("src/app/admin/courses/new/page.tsx")
    const editPage = read("src/app/admin/courses/[id]/edit/page.tsx")

    for (const src of [newPage, editPage]) {
      expect(src).not.toContain('"cover_url"')
      expect(src).not.toContain('"category_key"')
      expect(src).not.toContain('"sub_category_key"')
      expect(src).not.toContain('"source_name"')
      expect(src).not.toContain('"is_published"')
      expect(src).toContain("coverUrl")
      expect(src).toContain("categoryKey")
      expect(src).toContain("subCategoryKey")
      expect(src).toContain("textbookVersion")
      expect(src).toContain("editionTag")
      expect(src).toContain("contentType")
      expect(src).toContain("COURSE_CATEGORIES")
    }
  })

  it("课程 API 支持空更新保护、缓存失效与筛选/课时数统计", () => {
    const listRoute = read("src/app/api/admin/courses/route.ts")
    const itemRoute = read("src/app/api/admin/courses/[id]/route.ts")

    expect(listRoute).toContain("escapeLike")
    expect(listRoute).toContain("courses.description")
    expect(listRoute).toContain("lessonCount")
    expect(listRoute).toContain("STATS_KEYS.totalCourses")

    expect(itemRoute).toContain("aliveLesson")
    expect(itemRoute).toContain("STATS_KEYS.totalCourses")
    expect(itemRoute).toContain("textbookVersion")
    expect(itemRoute).toContain("editionTag")
    expect(itemRoute).toContain("contentType")
  })

  it("课时新建与编辑页统一使用 courseId / sortOrder，并采用可搜索课程下拉框", () => {
    const newPage = read("src/app/admin/lessons/new/page.tsx")
    const editPage = read("src/app/admin/lessons/[id]/edit/page.tsx")

    for (const src of [newPage, editPage]) {
      expect(src).not.toContain('name="course_id"')
      expect(src).not.toContain('name="sort_order"')
      expect(src).toContain('name="courseId"')
      expect(src).toContain('name="sortOrder"')
      expect(src).toContain("showSearch")
      expect(src).toContain("/api/admin/courses")
    }
  })

  it("课时 API 区分有无 courseId 的排序逻辑，补齐 escapeLike、缓存失效与空更新保护", () => {
    const listRoute = read("src/app/api/admin/lessons/route.ts")
    const itemRoute = read("src/app/api/admin/lessons/[id]/route.ts")

    expect(listRoute).toContain("escapeLike")
    expect(listRoute).toContain("desc(lessons.createdAt)")
    expect(listRoute).toContain("asc(lessons.sortOrder)")
    expect(listRoute).toContain("STATS_KEYS.totalLessons")

    expect(itemRoute).toContain("Object.keys(updates).length === 0")
  })
})

describe("2. 课程列表、课程详情与课时句子工作台", () => {
  it("课程列表使用 withFilter 保留回收站视图，提供分类/发布状态/来源筛选与课时数展示", () => {
    const src = read("src/app/admin/courses/page.tsx")
    expect(src).toContain("withFilter")
    expect(src).toContain("lessonCount")
    expect(src).toContain("categoryKey")
    expect(src).toContain("isPublished")
    expect(src).toContain("source")
  })

  it("课程详情页移除原生 <select>，章节删除接入 DeleteRestoreButton，AI 生成补齐审计与成本埋点", () => {
    const detailPage = read("src/app/admin/courses/[id]/page.tsx")
    const aiGenRoute = read("src/app/api/admin/courses/[id]/ai-generate/route.ts")

    expect(detailPage).not.toContain("<select")
    expect(detailPage).toContain("DeleteRestoreButton")
    expect(detailPage).not.toContain("createProgress.includes(`${i + 1}/`)")
    expect(detailPage).toContain("App.useApp")

    expect(aiGenRoute).toContain('feature: "admin_course_generate"')
    expect(aiGenRoute).toContain("logAdminAction")
  })

  it("课时列表打通所属课程链接与句子工作台直达入口", () => {
    const src = read("src/app/admin/lessons/page.tsx")
    expect(src).toContain("/admin/courses/${")
    expect(src).toContain("句子工作台")
  })

  it("句子工作台校验写请求响应、同步切句结果、防竞态、提醒未保存更改并适配移动端", () => {
    const workbench = read("src/app/admin/courses/[id]/lessons/[lessonId]/page.tsx")
    const splitRoute = read("src/app/api/admin/sentences/[id]/split/route.ts")
    const extractRoute = read("src/app/api/admin/ai/extract-sentences/route.ts")

    expect(workbench).toContain("Math.max(-1")
    expect(workbench).toContain("min(520px, 100vw)")
    expect(workbench).toContain("selectedIdRef")
    expect(workbench).toContain("isDirty")

    expect(splitRoute).toContain('feature: "admin_sentence_split"')
    expect(splitRoute).toContain("try {")

    expect(extractRoute).toContain('feature: "admin_extract_sentences"')
    expect(extractRoute).toContain("logAdminAction")
  })
})

describe("3. Studio 审核、句子管理、教材导入、素材库与知识库", () => {
  it("Studio 审核：takedown 走 softDeleteCourse，approve 含状态机守卫与事务并失效三项缓存，前端关闭下架弹窗", () => {
    const reviewRoute = read("src/app/api/admin/studio/[id]/review/route.ts")
    const listRoute = read("src/app/api/admin/studio/route.ts")
    const page = read("src/app/admin/studio/page.tsx")

    expect(reviewRoute).toContain("softDeleteCourse")
    expect(reviewRoute).toContain(".transaction(")
    expect(reviewRoute).toContain("STATS_KEYS.totalCourses")
    expect(reviewRoute).toContain("STATS_KEYS.totalLessons")
    expect(reviewRoute).toContain("STATS_KEYS.totalSentences")

    // 带 status 分支也必须按创建时间倒序
    const orderByMatches = listRoute.match(/orderBy\(desc\(incubatorProjects\.createdAt\)\)/g) ?? []
    expect(orderByMatches.length).toBeGreaterThanOrEqual(2)

    expect(page).toContain("setTakedownRow(null)")
    expect(page).toContain("App.useApp")
    expect(page).toContain("/admin/courses/")
  })

  it("句子管理：列表支持回收站切换、准确搜索提示与工作台跳转，API 降级计数带 aliveSentence，新建/编辑使用 wordsCount", () => {
    const listPage = read("src/app/admin/sentences/page.tsx")
    const newPage = read("src/app/admin/sentences/new/page.tsx")
    const editPage = read("src/app/admin/sentences/[id]/edit/page.tsx")
    const route = read("src/app/api/admin/sentences/route.ts")

    expect(listPage).toContain("DeletedViewToggle")
    expect(listPage).toContain("全库搜索中文（至少 2 个汉字）")
    expect(listPage).toContain("在当前课时内搜索中英文")

    expect(newPage).not.toContain('name="words_count"')
    expect(newPage).toContain('name="wordsCount"')
    expect(editPage).not.toContain('name="words_count"')
    expect(editPage).toContain('name="wordsCount"')

    // 两次 count(*) 降级/计算都带 aliveSentence
    const aliveWhereCount = (route.match(/\.where\(aliveSentence\)/g) ?? []).length
    expect(aliveWhereCount).toBeGreaterThanOrEqual(2)
    expect(route).toContain("lessonTitle")
    expect(route).toContain("courseTitle")
  })

  it("教材导入：两级课程→课时选择、upload 复用 extractTextFromFile、save 校验课时并递增 sortOrder", () => {
    const page = read("src/app/admin/materials/page.tsx")
    const uploadRoute = read("src/app/api/admin/materials/upload/route.ts")
    const saveRoute = read("src/app/api/admin/materials/save/route.ts")

    expect(page).toContain("App.useApp")
    expect(page).not.toContain('rowKey="english"')

    expect(uploadRoute).toContain("extractTextFromFile")
    expect(saveRoute).toContain("aliveLesson")
    expect(saveRoute).toContain("MAX(")
  })

  it("素材库与图片上传：分页、防抖、scroll max-content、escapeLike 与上传审计", () => {
    const page = read("src/app/admin/media/page.tsx")
    const route = read("src/app/api/admin/media-links/route.ts")
    const uploadImg = read("src/app/api/admin/upload/image/route.ts")

    expect(page).toContain('scroll={{ x: "max-content" }}')
    expect(page).not.toContain('params.set("pageSize", "100")')
    expect(page).not.toContain("CopyOutlined")

    expect(route).toContain("escapeLike")
    expect(uploadImg).toContain("logAdminAction")
  })

  it("知识库：URL 参数同步（Suspense）、非表单更新保留原有 model、表单模板按钮与实时结构预览", () => {
    const page = read("src/app/admin/knowledge/page.tsx")
    const editPage = read("src/app/admin/knowledge/[id]/page.tsx")
    const itemRoute = read("src/app/api/admin/knowledge/[id]/route.ts")
    const form = read("src/components/admin/KnowledgeLessonForm.tsx")

    expect(page).toContain("Suspense")
    expect(page).toContain("useSearchParams")

    expect(editPage).toContain('editSource: "form"')
    expect(itemRoute).toContain("editSource")
    expect(itemRoute).toContain("existing.model")

    expect(form).toContain("填入示例模板")
    expect(form).toContain("实时结构预览")
    expect(form).not.toContain('gridTemplateColumns: "1fr 120px 120px 160px"')
  })
})

describe("4. 路由处理程序运行时行为单测（Mock DB & Auth）", () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it("PUT /api/admin/knowledge/[id] 在未传 editSource='form' 时保留 AI 生成的 model，传了则置为 human", async () => {
    const existingRow = {
      id: "kb-1",
      channelKey: "grammar",
      slug: "present-perfect",
      title: "现在完成时",
      summary: "简介",
      tags: ["时态"],
      minutes: 5,
      sortOrder: 1,
      status: "draft" as const,
      model: "deepseek-flash",
      content: [{ heading: "定义", paragraphs: ["这是第一段讲解。"] }],
    }

    const state: { lastSetPayload: Record<string, unknown> | null } = { lastSetPayload: null }

    vi.doMock("@/lib/admin-auth", () => ({
      requireAdmin: async () => ({ userId: "admin-1" }),
    }))
    vi.doMock("@/lib/admin-audit", () => ({
      logAdminAction: async () => {},
    }))
    vi.doMock("@/lib/db", () => ({
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => {
                // 第一次查 existing，第二次查 dupe（返回空），第三次查更新后的 row
                return selectQueue.shift() ?? []
              },
            }),
          }),
        }),
        update: () => ({
          set: (payload: Record<string, unknown>) => {
            state.lastSetPayload = payload
            return {
              where: async () => {},
            }
          },
        }),
      },
    }))

    const selectQueue: unknown[][] = []
    const { PUT } = await import("@/app/api/admin/knowledge/[id]/route")

    // 场景 A：列表页一键发布（未传 editSource）→ 保留 deepseek-flash
    selectQueue.push([existingRow], [], [{ ...existingRow, status: "published" }])
    const resPublish = await PUT(
      new Request("http://localhost/api/admin/knowledge/kb-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelKey: "grammar",
          slug: "present-perfect",
          title: "现在完成时",
          status: "published",
          content: null,
        }),
      }),
      { params: Promise.resolve({ id: "kb-1" }) },
    )
    expect(resPublish.status).toBe(200)
    expect(state.lastSetPayload?.model).toBe("deepseek-flash")

    // 场景 B：表单人工编辑保存（editSource: "form"）→ 记为 human
    selectQueue.push([existingRow], [], [{ ...existingRow, model: "human" }])
    const resForm = await PUT(
      new Request("http://localhost/api/admin/knowledge/kb-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channelKey: "grammar",
          slug: "present-perfect",
          title: "现在完成时（人工修订）",
          status: "published",
          editSource: "form",
          content: existingRow.content,
        }),
      }),
      { params: Promise.resolve({ id: "kb-1" }) },
    )
    expect(resForm.status).toBe(200)
    expect(state.lastSetPayload?.model).toBe("human")
  })

  it("POST /api/admin/studio/[id]/review 对 draft/archived/failed 的 approve 请求予以 409 拦截", async () => {
    let mockedStatus = "draft"

    vi.doMock("@/lib/admin-auth", () => ({
      requireAdmin: async () => ({ userId: "admin-1" }),
    }))
    vi.doMock("@/lib/admin-audit", () => ({
      logAdminAction: async () => {},
    }))
    vi.doMock("@/lib/stats-cache", () => ({
      invalidateCachedCount: async () => {},
      STATS_KEYS: {
        totalCourses: "stats.total_courses",
        totalLessons: "stats.total_lessons",
        totalSentences: "stats.total_sentences",
      },
    }))
    vi.doMock("@/lib/soft-delete", async (importOriginal) => {
      const actual = await importOriginal<typeof import("@/lib/soft-delete")>()
      return {
        ...actual,
        softDeleteCourse: vi.fn(async () => ({ lessons: 1, sentences: 10 })),
      }
    })
    vi.doMock("@/lib/db", () => ({
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  id: "proj-1",
                  title: "测试投稿",
                  status: mockedStatus,
                  sentencesJson: [{ english: "Hello world.", chinese: "你好世界。" }],
                  sentenceCount: 1,
                  ownerId: "user-1",
                  courseId: "course-1",
                },
              ],
            }),
          }),
        }),
      },
    }))

    const { POST } = await import("@/app/api/admin/studio/[id]/review/route")

    for (const forbidden of ["draft", "archived", "failed"]) {
      mockedStatus = forbidden
      const res = await POST(
        new Request("http://localhost/api/admin/studio/proj-1/review", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "approve" }),
        }),
        { params: Promise.resolve({ id: "proj-1" }) },
      )
      expect(res.status, `status=${forbidden} 应被拒绝通过上架`).toBe(409)
    }
  })

  it("POST /api/admin/materials/analyze 成功解析后返回 200 及 sentences 数组", async () => {
    vi.doMock("@/lib/admin-auth", () => ({
      requireAdmin: async () => ({ userId: "admin-analyze-1" }),
    }))
    vi.doMock("@/lib/admin-audit", () => ({
      logAdminAction: async () => {},
    }))
    vi.doMock("@/lib/llm", () => ({
      llmCall: vi.fn(async () =>
        JSON.stringify([
          {
            english: "Practice makes perfect.",
            chinese: "熟能生巧。",
            difficulty: 1,
            words: [{ english: "Practice", chinese: "练习", phonetic: "/ˈpræktɪs/", pos: "名词" }],
            chunks: [
              { order: 1, text: "Practice makes", chinese: "练习造就" },
              { order: 2, text: "Practice makes perfect.", chinese: "熟能生巧。" },
            ],
          },
        ]),
      ),
    }))
    vi.doMock("@/lib/db", () => ({
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  id: "imp-1",
                  filename: "unit1.txt",
                  rawText: "Practice makes perfect.",
                },
              ],
            }),
          }),
        }),
        update: () => ({
          set: () => ({
            where: async () => {},
          }),
        }),
      },
    }))

    const { POST } = await import("@/app/api/admin/materials/analyze/route")
    const res = await POST(
      new Request("http://localhost/api/admin/materials/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ importId: "imp-1" }),
      }),
    )
    expect(res).toBeInstanceOf(Response)
    expect(res.status).toBe(200)
    const json = (await res.json()) as { data: Array<{ english: string }> }
    expect(json.data).toHaveLength(1)
    expect(json.data[0].english).toBe("Practice makes perfect.")
  })

  it("PUT /api/admin/courses/[id] 拦截空更新体，并在切换 isPublished 时失效 totalCourses 缓存", async () => {
    const invalidatedKeys: string[] = []
    vi.doMock("@/lib/admin-auth", () => ({
      requireAdmin: async () => ({ userId: "admin-course-1" }),
    }))
    vi.doMock("@/lib/admin-audit", () => ({
      diffAuditFields: () => ({}),
      logAdminAction: async () => {},
    }))
    vi.doMock("@/lib/stats-cache", () => ({
      invalidateCachedCount: async (k: string) => {
        invalidatedKeys.push(k)
      },
      STATS_KEYS: {
        totalCourses: "stats.total_courses",
        totalLessons: "stats.total_lessons",
        totalSentences: "stats.total_sentences",
      },
    }))
    const courseRow = {
      id: "c-1",
      title: "新概念一",
      isPublished: 0,
    }
    vi.doMock("@/lib/db", () => ({
      db: {
        select: () => ({
          from: () => ({
            where: () => ({
              limit: async () => [courseRow],
            }),
          }),
        }),
        update: () => ({
          set: () => ({
            where: async () => {},
          }),
        }),
      },
    }))

    const { PUT } = await import("@/app/api/admin/courses/[id]/route")

    // 空更新保护 → 400
    const emptyRes = await PUT(
      new Request("http://localhost/api/admin/courses/c-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: "c-1" }) },
    )
    expect(emptyRes.status).toBe(400)

    // 切换发布状态 0 -> 1 → 失效 totalCourses
    const pubRes = await PUT(
      new Request("http://localhost/api/admin/courses/c-1", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: 1 }),
      }),
      { params: Promise.resolve({ id: "c-1" }) },
    )
    expect(pubRes.status).toBe(200)
    expect(invalidatedKeys).toContain("stats.total_courses")
  })

  it("POST /api/admin/materials/save 拦截不存在的 lessonId，并从当前最大 sortOrder + 1 递增赋值", async () => {
    let insertedRows: Array<{ english: string; sortOrder: number }> = []
    let lessonLookupResult: Array<{ id: string; title: string }> = []

    vi.doMock("@/lib/admin-auth", () => ({
      requireAdmin: async () => ({ userId: "admin-save-1" }),
    }))
    vi.doMock("@/lib/admin-audit", () => ({
      logAdminAction: async () => {},
    }))
    vi.doMock("@/lib/stats-cache", () => ({
      invalidateCachedCount: async () => {},
      STATS_KEYS: {
        totalCourses: "stats.total_courses",
        totalLessons: "stats.total_lessons",
        totalSentences: "stats.total_sentences",
      },
    }))
    vi.doMock("@/lib/knowledge-preburn", () => ({
      queueKnowledgePreburn: () => {},
    }))
    vi.doMock("@/lib/db", () => ({
      db: {
        select: () => ({
          from: () => ({
            where: () =>
              Object.assign(Promise.resolve([{ maxSort: 7 }]), {
                limit: async () => lessonLookupResult,
              }),
          }),
        }),
        insert: () => ({
          values: async (rows: Array<{ english: string; sortOrder: number }>) => {
            insertedRows = rows
          },
        }),
      },
    }))

    const { POST } = await import("@/app/api/admin/materials/save/route")

    // 不存在的 lessonId → 404
    lessonLookupResult = []
    const res404 = await POST(
      new Request("http://localhost/api/admin/materials/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lessonId: "missing-lesson",
          sentences: [{ english: "Hello.", chinese: "你好。" }],
        }),
      }),
    )
    expect(res404.status).toBe(404)

    // 存在的 lessonId（maxSort=7）→ 新句 sortOrder 为 8, 9
    lessonLookupResult = [{ id: "lesson-ok", title: "Lesson 1" }]
    const res201 = await POST(
      new Request("http://localhost/api/admin/materials/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lessonId: "lesson-ok",
          sentences: [
            { english: "First new sentence.", chinese: "新句一。" },
            { english: "Second new sentence.", chinese: "新句二。" },
          ],
        }),
      }),
    )
    expect(res201.status).toBe(201)
    expect(insertedRows.map((r) => r.sortOrder)).toEqual([8, 9])
  })
})
