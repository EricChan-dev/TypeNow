/**
 * 课时 / 课程完成奖励的判定规则（src/lib/reward-rules.ts）。
 *
 * 存在的理由：lesson_complete / course_complete 此前**完全不校验**——
 * refId 由客户端自选，而去重键是 (user, type, refId, 上海日历日)，
 * 于是 curl 一串随机字符串就能无限领 30 / 100 钻石，再兑换 /api/chat 的
 * DeepSeek 调用（真金白银）。这个文件把「必须真的练过」变成可回归的约束。
 *
 * 门槛口径（2026-10 会员调整后）：免费档限制在**时间**维度（每天 30 分钟，
 * lib/free-time），内容维度全员一致 —— /api/courses/sentences 对所有人下发
 * **全量**句子。因此「练完一节课」对会员与非会员是同一个门槛：练完该课
 * 实际会下发的全部句子。（此前非会员只下发每课前 5 句、门槛随之缩水的
 * 试学机制已退役。）
 */
import { describe, it, expect } from "vitest"
import { COIN_COURSE_COMPLETE, COIN_LESSON_COMPLETE } from "@/lib/coins"
import {
  COURSE_COMPLETE_REWARD,
  LESSON_COMPLETE_REWARD,
  isCourseCompleted,
  isLessonCompleted,
  requiredPracticeCount,
} from "@/lib/reward-rules"

describe("奖励额度常量", () => {
  it("单位是金币，额度为 课时 20 / 课程 100（2026-09-29 由钻石改为金币）", () => {
    // 原值 30 / 100 是**钻石**口径。双货币拆分后练习奖励改发金币，
    // 课时额度同时下调到 20 —— 金币是准现金（1000 金币 ≈ 1 天会员），
    // 不能沿用钻石时代那种"随手给 30、100"的力度。
    expect(LESSON_COMPLETE_REWARD).toBe(20)
    expect(COURSE_COMPLETE_REWARD).toBe(100)
  })

  it("与 lib/coins.ts 同源（不得各写一份数）", () => {
    expect(LESSON_COMPLETE_REWARD).toBe(COIN_LESSON_COMPLETE)
    expect(COURSE_COMPLETE_REWARD).toBe(COIN_COURSE_COMPLETE)
  })
})

describe("requiredPracticeCount · 门槛推导", () => {
  it("门槛 = 该课实际会下发的全部句数（全员同门槛，不按身份缩水）", () => {
    expect(requiredPracticeCount(50)).toBe(50)
    expect(requiredPracticeCount(1)).toBe(1)
    expect(requiredPracticeCount(960)).toBe(960)
  })

  it("没有可练内容的课时门槛为 0（无法判定为完成）", () => {
    expect(requiredPracticeCount(0)).toBe(0)
    expect(requiredPracticeCount(-3)).toBe(0)
    expect(requiredPracticeCount(Number.NaN)).toBe(0)
  })
})

describe("isLessonCompleted · 课时完成判定", () => {
  it("练满整课 → 通过", () => {
    expect(isLessonCompleted(50, 50)).toBe(true)
  })

  it("少练一句 → 不通过", () => {
    expect(isLessonCompleted(49, 50)).toBe(false)
  })

  it("多练几句仍然通过（幂等，不因超出而失败）", () => {
    expect(isLessonCompleted(80, 50)).toBe(true)
  })

  it("回归：零练习记录永远不通过（原漏洞是随机 refId 即可领奖）", () => {
    for (const served of [1, 3, 10, 50, 960]) {
      expect(isLessonCompleted(0, served)).toBe(false)
    }
  })

  it("回归：可练句数为 0 的课时不能凭 0 >= 0 通过", () => {
    expect(isLessonCompleted(0, 0)).toBe(false)
    // 即使有练习记录（例如内容事后被下架），也不该把不可练的课时算成完成
    expect(isLessonCompleted(5, 0)).toBe(false)
  })
})

describe("isCourseCompleted · 课程完成判定", () => {
  it("每一节可练课时都达标 → 通过", () => {
    expect(
      isCourseCompleted([
        { served: 10, practiced: 10 },
        { served: 3, practiced: 3 },
      ]),
    ).toBe(true)
  })

  it("只要有一节没达标 → 不通过（不能抽查式完成）", () => {
    expect(
      isCourseCompleted([
        { served: 10, practiced: 10 },
        { served: 10, practiced: 9 },
      ]),
    ).toBe(false)
  })

  it("整课不可练的课时（served=0）不计入门槛，否则奖励永远领不到", () => {
    expect(
      isCourseCompleted([
        { served: 10, practiced: 10 },
        { served: 0, practiced: 0 },
      ]),
    ).toBe(true)
  })

  it("课程里一节可练课时都没有 → 不通过（空课程不算完成）", () => {
    expect(isCourseCompleted([])).toBe(false)
    expect(
      isCourseCompleted([
        { served: 0, practiced: 0 },
        { served: 0, practiced: 0 },
      ]),
    ).toBe(false)
  })

  it("回归：整门课零练习永远不通过", () => {
    const stats = Array.from({ length: 12 }, () => ({ served: 20, practiced: 0 }))
    expect(isCourseCompleted(stats)).toBe(false)
  })

  it("门槛只认本课实际下发句数：served 与 practiced 同值即完成（内容口径漂移时这里会先红）", () => {
    // served 是课程接口两步取数的产物 —— 若某天下发口径再次收紧，
    // 这里应与 courses/sentences 的实际行为一起调整，而不是悄悄改门槛。
    const stats = Array.from({ length: 5 }, () => ({ served: 40, practiced: 40 }))
    expect(isCourseCompleted(stats)).toBe(true)
  })
})
