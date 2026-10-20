import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// node 环境不挂载 React/MySQL；与 study-plan-modes.test.ts 同用「源码标记」手法，
// 钉住批次 C 生词本/学习记录两条新路由（C5）与 enrich 兜底链迁移（session 共用一份）。
const wordsSource = readFileSync("src/app/api/study-plan/words/route.ts", "utf8")
const recordSource = readFileSync("src/app/api/study-plan/record/route.ts", "utf8")
const libSource = readFileSync("src/lib/study-plan.ts", "utf8")
const sessionSource = readFileSync("src/app/api/study-plan/session/route.ts", "utf8")

describe("study plan words：生词本清单（C5）", () => {
  it("filter 白名单 all|learning|mastered|wrong，非法值 400", () => {
    expect(wordsSource).toMatch(/FILTERS = \["all", "learning", "mastered", "wrong"\]/)
    expect(wordsSource).toMatch(/error: "invalid_filter"/)
  })

  it("filter 空串/纯空白视为缺省 all（与 answer 路由 mode 缺省口径一致）", () => {
    expect(wordsSource).toMatch(
      /\(request\.nextUrl\.searchParams\.get\("filter"\) \?\? ""\)\.trim\(\) \|\| "all"/
    )
  })

  it("≤200 行 + weak 序（与自由练习同一条排序口径）", () => {
    expect(wordsSource).toMatch(/WORDS_LIMIT = 200/)
    expect(wordsSource).toMatch(/resolveFreeOrder\(orderRows, "weak"\)\.slice\(0, WORDS_LIMIT\)/)
  })

  it("wrong=错过至少一次的词；learning/mastered 按 SRS 状态过滤", () => {
    expect(wordsSource).toMatch(/gt\(studyPlanWords\.wrongCount, 0\)/)
    expect(wordsSource).toMatch(/eq\(studyPlanWords\.status, "learning"\)/)
    expect(wordsSource).toMatch(/eq\(studyPlanWords\.status, "mastered"\)/)
  })

  it("释义走 enrich 三层兜底链（生词本无现算元数据，preMeta 传空 Map）", () => {
    expect(wordsSource).toMatch(/await enrich\(plan\.courseId, words, new Map\(\)\)/)
  })

  it("单计划语义：无计划 404", () => {
    expect(wordsSource).toMatch(/error: "no_plan"/)
  })
})

describe("study plan record：学习记录（C5）", () => {
  it("近 100 条流水，created_at DESC + id DESC 稳定序", () => {
    expect(recordSource).toMatch(/RECORD_LIMIT = 100/)
    expect(recordSource).toMatch(
      /\.orderBy\(desc\(studyPlanAnswers\.createdAt\), desc\(studyPlanAnswers\.id\)\)/
    )
    expect(recordSource).toMatch(/\.limit\(RECORD_LIMIT\)/)
  })

  it("汇总是全量口径：count + sum 聚合，没练过时 accuracy 给 null", () => {
    expect(recordSource).toMatch(/count\(\*\)/)
    expect(recordSource).toMatch(/coalesce\(sum\(/)
    expect(recordSource).toMatch(/accuracy: total > 0 \? correct \/ total : null/)
  })

  it("单计划语义：无计划 404", () => {
    expect(recordSource).toMatch(/error: "no_plan"/)
  })
})

describe("enrich 兜底链迁移：session 与生词本共用一份", () => {
  it("enrich 定义迁入 lib/study-plan.ts 并 export", () => {
    expect(libSource).toMatch(/export async function enrich\(/)
  })

  it("session 路由不再有本地副本，改为 import", () => {
    expect(sessionSource).not.toMatch(/async function enrich\(/)
    expect(sessionSource).toMatch(/  enrich,/)
  })
})
