/**
 * 链路三：学习主流程（课程广场 → 课时 → 句子 → 练习打点 → 进度）
 *
 * 这一段的重点是「内容可见性」与「数据口径」：
 *   - 未发布课程/课时/句子绝不能从任何公开接口泄露；
 *   - 练习分数只能由服务端按 mistakes 推导，客户端不能直接提交分数；
 *   - 学习进度是 upsert + 取大值，不能被重复调用刷小，也不能重复累加 learner_count。
 */
import { describe, it, expect, beforeEach } from "vitest"
import { ApiClient } from "./helpers/api"
import { FIXTURE, seedFixtures, q, one } from "./helpers/db"
import { insertUser } from "./helpers/factories"
import { FREE_PRACTICE_SECONDS_PER_DAY } from "@/lib/free-time"

beforeEach(async () => {
  await seedFixtures()
})

describe("课程广场 /api/courses/list", () => {
  it("公开接口：未登录可访问，且只返回已发布课程", async () => {
    const res = await ApiClient.anonymous().get<{
      data: Array<{ id: string; title: string; isPublished: number }>
      total: number
    }>("/api/courses/list")

    expect(res.status).toBe(200)
    expect(res.body.total).toBe(1)
    expect(res.body.data.map((c) => c.id)).toEqual([FIXTURE.coursePublished])
    expect(res.body.data.every((c) => c.isPublished === 1)).toBe(true)
  })

  it("关键词搜索命中标题，未命中返回空", async () => {
    const hit = await ApiClient.anonymous().get<{ total: number }>(
      "/api/courses/list?search=已发布"
    )
    expect(hit.body.total).toBe(1)

    const miss = await ApiClient.anonymous().get<{ total: number; data: unknown[] }>(
      "/api/courses/list?search=不存在的课程名"
    )
    expect(miss.body.total).toBe(0)
    expect(miss.body.data).toEqual([])
  })

  it("search 里的 LIKE 通配符被当成普通字符（% 不应返回全部）", async () => {
    const res = await ApiClient.anonymous().get<{ total: number }>("/api/courses/list?search=%25")
    expect(res.body.total).toBe(0)
  })

  it("分页参数生效，pageSize 有上限（不能一次拖走整张表）", async () => {
    const res = await ApiClient.anonymous().get<{ data: unknown[] }>(
      "/api/courses/list?current=1&pageSize=100000"
    )
    expect(res.status).toBe(200)
    expect(Array.isArray(res.body.data)).toBe(true)
    expect(res.body.data.length).toBeLessThanOrEqual(100)
  })

  it("非法的 page/pageSize 不会 500（NaN 不能进 SQL）", async () => {
    for (const qs of ["current=abc", "pageSize=abc", "current=-5", "pageSize=0"]) {
      const res = await ApiClient.anonymous().get<{ data: unknown[] }>(`/api/courses/list?${qs}`)
      expect(res.status).toBe(200)
      expect(Array.isArray(res.body.data)).toBe(true)
    }
  })

  it("categoryKey=all 与具体分类：不存在的分类返回空", async () => {
    const all = await ApiClient.anonymous().get<{ total: number }>(
      "/api/courses/list?categoryKey=all"
    )
    expect(all.body.total).toBe(1)

    const none = await ApiClient.anonymous().get<{ total: number }>(
      "/api/courses/list?categoryKey=__no_such_category__"
    )
    expect(none.body.total).toBe(0)
  })

  it("排序模式 name / most_used / latest 均可用", async () => {
    for (const sortMode of ["name", "most_used", "latest", "unknown_mode"]) {
      const res = await ApiClient.anonymous().get<{ total: number }>(
        `/api/courses/list?sortMode=${sortMode}`
      )
      expect(res.status).toBe(200)
      expect(res.body.total).toBe(1)
    }
  })
})

/**
 * 课程广场的分类计数（/api/courses/counts）。
 *
 * 这里守的是「标签上的数字」和「点进去看到的列表」口径一致：
 * 计数接口多看一门未发布/已软删除的课，用户就会看到数字比列表多一个 ——
 * 这正是最难自查的一类 bug（数字看起来总是"差不多对"）。
 */
describe("课程广场 /api/courses/counts", () => {
  it("未登录可访问，且与列表接口的总数口径一致", async () => {
    const counts = await ApiClient.anonymous().get<{ total: number }>("/api/courses/counts")
    expect(counts.status).toBe(200)

    const list = await ApiClient.anonymous().get<{ total: number }>("/api/courses/list")
    expect(counts.body.total).toBe(list.body.total)
    expect(counts.body.total).toBe(1)
  })

  it("未发布课程不计入任何数字（否则标签会比列表多）", async () => {
    const res = await ApiClient.anonymous().get<{
      total: number
      categorized: number
      uncategorized: number
      categories: { key: string; count: number; subCategories: { key: string; count: number }[] }[]
    }>("/api/courses/counts")

    // 夹具里两门课：一门已发布、一门未发布。只有已发布那门该被算进来。
    expect(res.body.total).toBe(1)
    // 夹具课程没有 category_key，所以它只能落在「未分类」里
    expect(res.body.categorized).toBe(0)
    expect(res.body.uncategorized).toBe(1)

    const sum = res.body.categories.reduce((s, c) => s + c.count, 0)
    expect(sum).toBe(res.body.categorized)
    expect(sum + res.body.uncategorized).toBe(res.body.total)
  })

  it("始终返回全部分类与子分类（含 count=0 的），标签行不会随数据跳动", async () => {
    const res = await ApiClient.anonymous().get<{
      categories: { key: string; count: number; subCategories: { key: string; count: number }[] }[]
    }>("/api/courses/counts")

    expect(res.body.categories.map((c) => c.key)).toEqual([
      "graded_reading",
      "school_sync",
      "exam_prep",
      "practical",
    ])
    expect(res.body.categories.every((c) => c.subCategories.length > 0)).toBe(true)
    // 夹具数据下每个数都是 0，但标签本身一个都不能少
    expect(
      res.body.categories.every((c) => c.count === 0 && c.subCategories.every((s) => s.count === 0))
    ).toBe(true)
  })

  /**
   * 计数跟着搜索词走 —— 标签上的数字必须等于点进去看到的课程数。
   *
   * 这是「数字对不上」类 bug 的核心防线：两边口径一旦分叉，用户搜完点标签
   * 会看到数量变化，而那种错看起来总是"差不多对"，极难自查。
   */
  it("带 search 时，各分类计数与列表在同搜索词下逐项一致", async () => {
    const search = "测试"
    const counts = await ApiClient.anonymous().get<{ total: number; uncategorized: number }>(
      `/api/courses/counts?search=${encodeURIComponent(search)}`
    )
    const list = await ApiClient.anonymous().get<{ total: number }>(
      `/api/courses/list?search=${encodeURIComponent(search)}`
    )

    expect(counts.status).toBe(200)
    // 夹具里已发布那门标题含「测试」，未发布那门也含 —— 但只有已发布的该被算进来
    expect(counts.body.total).toBe(1)
    expect(counts.body.total).toBe(list.body.total)
    expect(counts.body.uncategorized).toBe(1)
  })

  it("search 不命中时计数归零（不是退化成静态总数）", async () => {
    const counts = await ApiClient.anonymous().get<{ total: number; categories: { count: number }[] }>(
      "/api/courses/counts?search=绝对不存在的课程名"
    )

    expect(counts.body.total).toBe(0)
    expect(counts.body.categories.every((c) => c.count === 0)).toBe(true)
  })

  it("counts 与 list 的 LIKE 转义口径一致（% 不能变成全表）", async () => {
    // 两边都必须把 % 当字面量：一旦有一边漏了转义，数字就会和列表分叉
    const counts = await ApiClient.anonymous().get<{ total: number }>("/api/courses/counts?search=%25")
    const list = await ApiClient.anonymous().get<{ total: number }>("/api/courses/list?search=%25")

    expect(counts.body.total).toBe(0)
    expect(counts.body.total).toBe(list.body.total)
  })

  it("search 只有空白时按「无搜索」处理（不该把列表清空）", async () => {
    const blank = await ApiClient.anonymous().get<{ total: number }>("/api/courses/counts?search=%20%20")
    const none = await ApiClient.anonymous().get<{ total: number }>("/api/courses/counts")

    expect(blank.body.total).toBe(none.body.total)
    expect(blank.body.total).toBe(1)
  })
})

describe("课程详情 /api/courses/[id]", () => {
  it("已发布 → 200；未发布 → 404；不存在 → 404", async () => {
    const ok = await ApiClient.anonymous().get<{ data: { id: string } }>(
      `/api/courses/${FIXTURE.coursePublished}`
    )
    expect(ok.status).toBe(200)
    expect(ok.body.data.id).toBe(FIXTURE.coursePublished)

    expect(
      (await ApiClient.anonymous().get(`/api/courses/${FIXTURE.courseUnpublished}`)).status
    ).toBe(404)
    expect((await ApiClient.anonymous().get(`/api/courses/not-a-real-id`)).status).toBe(404)
  })
})

describe("课时列表 /api/courses/[id]/lessons", () => {
  it("已发布课程 → 返回全部课时并按 sort_order 升序", async () => {
    const res = await ApiClient.anonymous().get<{
      data: Array<{ id: string; sortOrder: number }>
    }>(`/api/courses/${FIXTURE.coursePublished}/lessons`)

    expect(res.status).toBe(200)
    expect(res.body.data.map((l) => l.id)).toEqual([
      FIXTURE.lessonA1,
      FIXTURE.lessonA2,
      FIXTURE.lessonEmpty,
    ])
    const orders = res.body.data.map((l) => l.sortOrder)
    expect([...orders].sort((a, b) => a - b)).toEqual(orders)
  })

  it("未发布课程 → 404（不泄露课时）", async () => {
    expect(
      (await ApiClient.anonymous().get(`/api/courses/${FIXTURE.courseUnpublished}/lessons`)).status
    ).toBe(404)
  })
})

describe("句子列表 /api/courses/sentences", () => {
  it("未登录 → 401；缺 lessonId → 400", async () => {
    expect((await ApiClient.anonymous().get("/api/courses/sentences")).status).toBe(401)
    expect((await ApiClient.asUser(FIXTURE.userPro).get("/api/courses/sentences")).status).toBe(
      400
    )
  })

  it("未发布课程的课时 → 404；不存在的课时 → 404", async () => {
    for (const lessonId of [FIXTURE.lessonB1, "not-a-real-lesson"]) {
      const res = await ApiClient.asUser(FIXTURE.userPro).get(
        `/api/courses/sentences?lessonId=${lessonId}`
      )
      expect(res.status).toBe(404)
    }
  })

  it("非会员拿到全量句子与免费时长状态，而不是 403", async () => {
    // 原先非会员在这里被直接 403；试学机制（放行前 5 句）已退役。
    // 2026-10 起免费档限制在**时长**维度：内容对全员全量下发，响应带
    // freeTime（每日额度状态，见 lib/free-time），不再有 trial 截断字段。
    const res = await ApiClient.asUser(FIXTURE.userFree).get<{
      sentences: Array<{ id: string }>
      freeTime: { limitSeconds: number; remainingSeconds: number; exhausted: boolean } | null
      trialAvailable: boolean
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonA1}`)

    expect(res.status).toBe(200)
    // 夹具本课 3 句 → 全部下发（限时不限句），且按 sort_order 升序
    expect(res.body.sentences.map((s) => s.id)).toEqual([
      FIXTURE.sentA1Plain,
      FIXTURE.sentA1Curly,
      FIXTURE.sentA1Dash,
    ])
    // 免费时长状态随响应下发，额度与 lib/free-time 同源
    expect(res.body.freeTime).not.toBeNull()
    expect(res.body.freeTime!.limitSeconds).toBe(FREE_PRACTICE_SECONDS_PER_DAY)
    expect(res.body.freeTime!.remainingSeconds).toBeGreaterThanOrEqual(0)
    expect(res.body.trialAvailable).toBe(true)
    // 旧的截断字段必须消失（前端不能再用它做付费引导）
    expect(res.body).not.toHaveProperty("trial")
  })

  it("非会员与会员拿到相同的全量句子（7 句，远超旧试学上限 5）", async () => {
    // 夹具本课原有 3 句，补 4 句凑到 7 句 —— 7 > 旧试学上限 5，
    // 恰好钉住「内容不再按句数截断」这条边界。
    // 必须插「可用句」（题干含中文、答案可输入），否则会被 usableSentenceSql 过滤掉。
    const extra = [
      { id: "e2e-trial-extra-1", chinese: "今天天气很好。", english: "The weather is nice today.", sortOrder: 3 },
      { id: "e2e-trial-extra-2", chinese: "我喜欢读书。", english: "I like reading books.", sortOrder: 4 },
      { id: "e2e-trial-extra-3", chinese: "他昨天去了公园。", english: "He went to the park yesterday.", sortOrder: 5 },
      { id: "e2e-trial-extra-4", chinese: "我们下周见面。", english: "We will meet next week.", sortOrder: 6 },
    ]
    for (const s of extra) {
      const wordCount = s.english.split(/\s+/).filter(Boolean).length
      await q(
        `INSERT INTO sentences (id, chinese, english, lesson_id, sort_order, words, words_count)
         VALUES (?, ?, ?, ?, ?, CAST(? AS JSON), ?)`,
        [
          s.id,
          s.chinese,
          s.english,
          FIXTURE.lessonA1,
          s.sortOrder,
          JSON.stringify([{ english: s.english, chinese: null, phonetic: null, pos: "" }]),
          wordCount,
        ]
      )
    }

    const free = await ApiClient.asUser(FIXTURE.userFree).get<{
      sentences: Array<{ id: string }>
      freeTime: { exhausted: boolean } | null
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonA1}`)

    expect(free.status).toBe(200)
    // 非会员拿到全部 7 句 —— 免费档限制在时长，不限句数
    expect(free.body.sentences).toHaveLength(7)
    expect(free.body).not.toHaveProperty("trial")

    // 会员同样全量下发（内容口径双方一致，差异只在 freeTime）
    const pro = await ApiClient.asUser(FIXTURE.userPro).get<{
      sentences: unknown[]
      freeTime: unknown
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonA1}`)

    expect(pro.status).toBe(200)
    expect(pro.body.sentences).toHaveLength(7)
    // 会员 freeTime 为 null（不限时长）
    expect(pro.body.freeTime).toBeNull()
  })

  it("会员：句子按 sort_order 升序返回，并带上分词结果", async () => {
    const res = await ApiClient.asUser(FIXTURE.userPro).get<{
      sentences: Array<{
        id: string
        english: string
        sortOrder: number
        words: Array<{ english: string; pos: string }>
      }>
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonA1}`)

    expect(res.status).toBe(200)
    expect(res.body.sentences.map((s) => s.id)).toEqual([
      FIXTURE.sentA1Plain,
      FIXTURE.sentA1Curly,
      FIXTURE.sentA1Dash,
    ])

    const curly = res.body.sentences.find((s) => s.id === FIXTURE.sentA1Curly)
    // don’t 必须是一个 token，不能裂成 don / t（否则用户要分两格输入）
    expect(curly?.words.map((w) => w.english)).toContain("don\u2019t")

    const plain = res.body.sentences.find((s) => s.id === FIXTURE.sentA1Plain)
    // 夹具的 words 是 `words()` 造的，它把标点全删了（replace(/[.,!?;:]/g, " ")），
    // 正是线上导入语料的真实形态。接口必须以 english 为骨架把句末句号补回来，
    // 否则练习页那行会少一个标点格（线上 335,291 条带 words 的句子里有 40% 对不上）。
    expect(plain?.words.map((w) => w.english)).toEqual([
      "I",
      "study",
      "English",
      "every",
      "day",
      ".",
    ])
    expect(plain?.words.at(-1)?.pos).toBe("标点")
  })

  it("words 为 null 的句子现场分词兜底（不返回空数组）", async () => {
    await q("UPDATE sentences SET words = NULL WHERE id = ?", [FIXTURE.sentA2Plain])
    const res = await ApiClient.asUser(FIXTURE.userPro).get<{
      sentences: Array<{ id: string; words: Array<{ english: string }> }>
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonA2}`)

    const s = res.body.sentences.find((x) => x.id === FIXTURE.sentA2Plain)
    expect(s?.words.map((w) => w.english)).toEqual(["She", "is", "a", "teacher", "."])
  })

  it("题干不可用的句子不返回（中文=英文 / 中文里根本没有中文）", async () => {
    // 线上 1,674 条这种句子，正是「中译英模式下中文栏显示英文」的来源
    await q(
      `INSERT INTO sentences (id, chinese, english, lesson_id, sort_order, words, words_count) VALUES
       ('55555555-5555-4555-8555-000000000001', 'mark', 'mark', ?, 1, NULL, 0),
       ('55555555-5555-4555-8555-000000000002', 'S3090', 'three o nine o', ?, 2, NULL, 0)`,
      [FIXTURE.lessonA2, FIXTURE.lessonA2]
    )
    const res = await ApiClient.asUser(FIXTURE.userPro).get<{
      sentences: Array<{ id: string; chinese: string }>
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonA2}`)

    expect(res.status).toBe(200)
    expect(res.body.sentences.map((s) => s.id)).toEqual([FIXTURE.sentA2Plain])
  })

  it("整节课题干都不可用时兜底原样返回，绝不返回空课（字母课 / 学普通话 就是这种）", async () => {
    // 这两种课时是**正常内容**，只是不符合「中文题干」假设：
    //   a/a b/b … 字母本身就是题干；维语题干 + 中文 english 压根不是中译英。
    // 它们与用户抱怨的 I/I 在数据上无法区分，所以只能按整节课兜底。
    await q(
      `INSERT INTO sentences (id, chinese, english, lesson_id, sort_order, words, words_count) VALUES
       ('55555555-5555-4555-8555-000000000011', 'a', 'a', ?, 0, NULL, 0),
       ('55555555-5555-4555-8555-000000000012', 'b', 'b', ?, 1, NULL, 0)`,
      [FIXTURE.lessonEmpty, FIXTURE.lessonEmpty]
    )
    const res = await ApiClient.asUser(FIXTURE.userPro).get<{
      sentences: Array<{ id: string; chinese: string; words: Array<{ english: string }> }>
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonEmpty}`)

    expect(res.status).toBe(200)
    expect(res.body.sentences.map((s) => s.chinese)).toEqual(["a", "b"])
    // 题干不可用也要照常重建 words，否则练习页无格可敲
    expect(res.body.sentences[0].words.map((w) => w.english)).toEqual(["a"])
  })

  it("答案不可用的句子绝不返回：整节课兜底也不行（线上 160 条，练习页 0 个输入框）", async () => {
    // english 为空 / 纯标点时 words 是 []，confirmWord 与 submitAll 都直接 return，
    // status 永远到不了 complete —— 句子永远不计入进度。这类题必须硬过滤。
    await q(
      `INSERT INTO sentences (id, chinese, english, lesson_id, sort_order, words, words_count) VALUES
       ('55555555-5555-4555-8555-000000000021', '冬天来了', '', ?, 0, NULL, 0),
       ('55555555-5555-4555-8555-000000000022', '冬天来了', '...', ?, 1, NULL, 0)`,
      [FIXTURE.lessonEmpty, FIXTURE.lessonEmpty]
    )

    const empty = await ApiClient.asUser(FIXTURE.userPro).get<{
      sentences: unknown[]
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonEmpty}`)

    expect(empty.status).toBe(200)
    // 即使整节课题干都"不可用"会触发兜底，答案检查也不会被放宽
    expect(empty.body.sentences).toEqual([])

    // 混在一节课里时只滤掉坏的那条，好的照常返回
    await q(
      `INSERT INTO sentences (id, chinese, english, lesson_id, sort_order, words, words_count) VALUES
       ('55555555-5555-4555-8555-000000000023', '这不是中译英', '', ?, 2, NULL, 0)`,
      [FIXTURE.lessonA2]
    )
    const mixed = await ApiClient.asUser(FIXTURE.userPro).get<{
      sentences: Array<{ id: string }>
    }>(`/api/courses/sentences?lessonId=${FIXTURE.lessonA2}`)

    expect(mixed.body.sentences.map((s) => s.id)).toEqual([FIXTURE.sentA2Plain])
  })
})

describe("练习打点 /api/practice/record", () => {
  it("未登录 → 401；缺 sentenceId → 400", async () => {
    expect(
      (await ApiClient.anonymous().post("/api/practice/record", { sentenceId: "x" })).status
    ).toBe(401)
    expect((await ApiClient.asUser(FIXTURE.userPro).post("/api/practice/record", {})).status).toBe(
      400
    )
  })

  it("分数由 mistakes 服务端推导，客户端提交的 score 无效", async () => {
    const api = ApiClient.asUser(FIXTURE.userPro)
    const cases: Array<[number, number, string]> = [
      [0, 10, "perfect"],
      [1, 6, "good"],
      [2, 6, "good"],
      [3, 2, "keep_trying"],
      [99, 2, "keep_trying"],
    ]

    for (const [mistakes, score, grade] of cases) {
      const res = await api.post<{ score: number; grade: string }>("/api/practice/record", {
        sentenceId: FIXTURE.sentA1Plain,
        mistakes,
      })
      expect(res.status).toBe(200)
      expect(res.body.score).toBe(score)
      expect(res.body.grade).toBe(grade)
    }

    // 伪造 score 不会落库
    await api.post("/api/practice/record", {
      sentenceId: FIXTURE.sentA1Plain,
      mistakes: 5,
      score: 10,
    })
    const row = await one<{ score: number; mistakes: number }>(
      "SELECT score, mistakes FROM practice_records WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1",
      [FIXTURE.userPro]
    )
    expect(Number(row?.score)).toBe(2)
    expect(Number(row?.mistakes)).toBe(5)
  })

  it("异常的 mistakes（负数/小数/NaN/字符串）被归一化成非负整数", async () => {
    const api = ApiClient.asUser(FIXTURE.userPro)
    for (const mistakes of [-5, 1.9, Number.NaN, "abc", null]) {
      const res = await api.post("/api/practice/record", {
        sentenceId: FIXTURE.sentA1Plain,
        mistakes,
      })
      expect(res.status).toBe(200)
    }

    const rows = await q<Array<{ mistakes: number; score: number }>>(
      "SELECT mistakes, score FROM practice_records WHERE user_id = ?",
      [FIXTURE.userPro]
    )
    for (const r of rows) {
      expect(Number.isInteger(Number(r.mistakes))).toBe(true)
      expect(Number(r.mistakes)).toBeGreaterThanOrEqual(0)
      expect([10, 6, 2]).toContain(Number(r.score))
    }
    // -5 / NaN / "abc" / null 都应为 0 次错误 → 10 分；1.9 → 1 次 → 6 分
    expect(rows.filter((r) => Number(r.mistakes) === 0).length).toBe(4)
    expect(rows.filter((r) => Number(r.mistakes) === 1).length).toBe(1)
  })

  it("isReview 正确落库，userInput 可以为空", async () => {
    const api = ApiClient.asUser(FIXTURE.userPro)
    await api.post("/api/practice/record", {
      sentenceId: FIXTURE.sentA1Plain,
      mistakes: 0,
      isReview: true,
    })
    await api.post("/api/practice/record", { sentenceId: FIXTURE.sentA2Plain, mistakes: 0 })

    const rows = await q<Array<{ is_review: number; user_input: string | null }>>(
      "SELECT is_review, user_input FROM practice_records WHERE user_id = ?",
      [FIXTURE.userPro]
    )
    expect(rows.length).toBe(2)
    expect(rows.filter((r) => Number(r.is_review) === 1).length).toBe(1)
    expect(rows.every((r) => r.user_input === null)).toBe(true)
  })

  it("记录只能写到自己名下", async () => {
    await ApiClient.asUser(FIXTURE.userFree).post("/api/practice/record", {
      sentenceId: FIXTURE.sentA1Plain,
      mistakes: 0,
    })
    const row = await one<{ c: number }>(
      "SELECT COUNT(*) AS c FROM practice_records WHERE user_id = ?",
      [FIXTURE.userPro]
    )
    expect(Number(row?.c)).toBe(0)
  })
})

describe("学习进度 /api/user/progress", () => {
  it("未登录 → 401；缺 courseId → 400", async () => {
    expect((await ApiClient.anonymous().get("/api/user/progress")).status).toBe(401)
    expect(
      (await ApiClient.asUser(FIXTURE.userPro).post("/api/user/progress", {})).status
    ).toBe(400)
  })

  it("首次学习：写入进度并把课程的学习人数 +1", async () => {
    const res = await ApiClient.asUser(FIXTURE.userPro).post("/api/user/progress", {
      courseId: FIXTURE.coursePublished,
      sentenceCount: 3,
    })
    expect(res.status).toBe(200)

    const row = await one<{ sentence_count: number }>(
      "SELECT sentence_count FROM user_course_progress WHERE user_id = ? AND course_id = ?",
      [FIXTURE.userPro, FIXTURE.coursePublished]
    )
    expect(Number(row?.sentence_count)).toBe(3)

    const course = await one<{ learner_count: number }>(
      "SELECT learner_count FROM courses WHERE id = ?",
      [FIXTURE.coursePublished]
    )
    expect(Number(course?.learner_count)).toBe(1)
  })

  it("重复学习：learner_count 不重复累加，sentenceCount 只增不减", async () => {
    const api = ApiClient.asUser(FIXTURE.userPro)
    await api.post("/api/user/progress", { courseId: FIXTURE.coursePublished, sentenceCount: 5 })
    await api.post("/api/user/progress", { courseId: FIXTURE.coursePublished, sentenceCount: 2 })
    await api.post("/api/user/progress", { courseId: FIXTURE.coursePublished, sentenceCount: 9 })

    const course = await one<{ learner_count: number }>(
      "SELECT learner_count FROM courses WHERE id = ?",
      [FIXTURE.coursePublished]
    )
    expect(Number(course?.learner_count)).toBe(1)

    const row = await one<{ sentence_count: number }>(
      "SELECT sentence_count FROM user_course_progress WHERE user_id = ? AND course_id = ?",
      [FIXTURE.userPro, FIXTURE.coursePublished]
    )
    expect(Number(row?.sentence_count)).toBe(9)

    const count = await one<{ c: number }>(
      "SELECT COUNT(*) AS c FROM user_course_progress WHERE user_id = ? AND course_id = ?",
      [FIXTURE.userPro, FIXTURE.coursePublished]
    )
    expect(Number(count?.c)).toBe(1)
  })

  it("GET 只返回自己的进度，并按最近学习时间倒序", async () => {
    await q(
      `INSERT INTO user_course_progress (id, user_id, course_id, last_studied_at, sentence_count)
       VALUES (UUID(), ?, ?, ?, 1), (UUID(), ?, ?, ?, 2)`,
      [
        FIXTURE.userPro,
        FIXTURE.coursePublished,
        new Date(Date.now() - 86400_000),
        FIXTURE.userPro,
        FIXTURE.courseUnpublished,
        new Date(),
      ]
    )
    // 别人的进度不能串进来
    await q(
      `INSERT INTO user_course_progress (id, user_id, course_id, last_studied_at, sentence_count)
       VALUES (UUID(), ?, ?, ?, 9)`,
      [FIXTURE.userFree, FIXTURE.coursePublished, new Date()]
    )

    const res = await ApiClient.asUser(FIXTURE.userPro).get<{
      data: Array<{ courseId: string }>
    }>("/api/user/progress")

    expect(res.status).toBe(200)
    expect(res.body.data.map((r) => r.courseId)).toEqual([
      FIXTURE.courseUnpublished,
      FIXTURE.coursePublished,
    ])
  })

  it("不同用户学习同一门课：learner_count 各自 +1", async () => {
    await ApiClient.asUser(FIXTURE.userPro).post("/api/user/progress", {
      courseId: FIXTURE.coursePublished,
    })
    const other = await insertUser({ isPro: 1 })
    await ApiClient.asUser(other).post("/api/user/progress", { courseId: FIXTURE.coursePublished })

    const course = await one<{ learner_count: number }>(
      "SELECT learner_count FROM courses WHERE id = ?",
      [FIXTURE.coursePublished]
    )
    expect(Number(course?.learner_count)).toBe(2)
  })
})

describe("练习页 SSR /home/learn/[courseId]", () => {
  it("渲染出可编辑的软键盘输入框（手机端唯一的输入通道）", async () => {
    // 练习页的输入完全依赖 document 上的 keydown，页面上没有可见输入框。
    // 触摸设备没有物理键盘，必须靠一个真实（非 readOnly）的 input 唤起软键盘；
    // 曾出现过 readOnly 的版本——iOS 对 readOnly 不弹键盘，等于手机上敲不了字。
    const res = await ApiClient.asUser(FIXTURE.userPro).get(
      `/home/learn/${FIXTURE.coursePublished}?lesson=${FIXTURE.lessonA1}`
    )

    expect(res.status).toBe(200)
    const inputs = [...res.raw.matchAll(/<input\b[^>]*>/g)].map((m) => m[0])
    const soft = inputs.filter((t) => t.includes("pointer-events-none"))

    expect(soft.length).toBeGreaterThan(0)
    expect(soft[0]).not.toMatch(/readonly/i)
  })
})
