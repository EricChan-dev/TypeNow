/**
 * AI 口语对练：纯函数层的回归测试。
 *
 * 只测「不依赖浏览器、不依赖网络」的部分 —— 模型本身不可断言，
 * 但**我们对模型输出的容错**可以，而且必须：一套对练能不能用，
 * 90% 取决于模型返回脏 JSON 时会不会把整页搞崩。
 *
 * 覆盖三类：
 *   1. 字典（catalog）：id 兜底、推荐位、开场白不空
 *   2. 解析（prompt）：裸 JSON / ```json 围栏 / 前后夹字 三种返回形态
 *   3. 离线兜底（local-fallback）：模型挂了也必须给出一份可读报告
 */

import { describe, expect, it } from "vitest"
import {
  DEFAULT_PERSONA_ID,
  LEVELS,
  PERSONAS,
  PURPOSES,
  TOPICS,
  buildOpeningLine,
  getLevel,
  getPersona,
  getPurpose,
  getTopic,
  isRecommended,
  normalizeConfig,
} from "@/lib/ai-talk/catalog"
import { extractJson, parseSummary, parseTurnResult } from "@/lib/ai-talk/prompt"
import { buildLocalSummary, buildLocalTurn } from "@/lib/ai-talk/local-fallback"
import type { TalkGoalState, TalkMessage } from "@/lib/ai-talk/types"

const goals: TalkGoalState[] = [
  { id: "g1", label: "点单", done: false },
  { id: "g2", label: "说冷热", done: false },
  { id: "g3", label: "收尾", done: false },
]

function msg(role: "user" | "assistant", text: string, i: number): TalkMessage {
  return { id: `m${i}`, role, text, at: i }
}

describe("ai-talk · 字典", () => {
  it("四个维度都有内容，且 id 不重复", () => {
    expect(PERSONAS.length).toBeGreaterThanOrEqual(4)
    expect(TOPICS.length).toBe(12)
    expect(LEVELS.length).toBe(4)
    expect(PURPOSES.length).toBeGreaterThanOrEqual(6)

    // 唯一性只在「同一维度内」成立：不同维度用同一个词很常见
    // （purpose 有 "travel"，topic 也可能有），跨维度去重是不对的断言。
    for (const group of [
      PERSONAS.map((p) => p.id),
      TOPICS.map((t) => t.id),
      LEVELS.map((l) => l.id),
      PURPOSES.map((p) => p.id),
    ]) {
      expect(new Set(group).size).toBe(group.length)
    }
  })

  it("每个助教都有独立音色，语速是人设的一部分而不是全部 1.0", () => {
    const voices = PERSONAS.map((p) => p.voice)
    expect(new Set(voices).size).toBe(PERSONAS.length)
    // 至少两个助教的语速不同 —— 否则「温柔」和「利落」听起来一样
    const rates = PERSONAS.map((p) => p.rate)
    expect(new Set(rates).size).toBeGreaterThan(1)
  })

  it("每个主题都自带三个目标和三个关键句（不能等模型回填）", () => {
    for (const t of TOPICS) {
      expect(t.goals.length).toBe(3)
      expect(t.keyPhrases.length).toBe(3)
      expect(t.sceneEn.length).toBeGreaterThan(0)
      expect(t.brief.length).toBeGreaterThan(0)
    }
  })

  it("难度越高句长上限越大", () => {
    const caps = LEVELS.map((l) => l.maxWords)
    expect(caps).toEqual([...caps].sort((a, b) => a - b))
  })

  it("非法 id 一律回落默认值，不抛错", () => {
    expect(getPersona("nope").id).toBe(DEFAULT_PERSONA_ID)
    expect(getTopic("nope").id).toBe("cafe")
    expect(getLevel("nope").id).toBe("a2")
    expect(getPurpose("nope").id).toBe("daily")
    // 体验开关也一并归一：默认短句 + 敢说优先（面向中小学生），
    // useCourse 默认开、useMistakes 默认关 —— 这两条是产品决定，不是实现细节。
    expect(normalizeConfig(null)).toEqual({
      personaId: "mia",
      topicId: "cafe",
      levelId: "a2",
      purposeId: "daily",
      replyLength: "short",
      focus: "fluency",
      offTopic: "pull",
      useCourse: true,
      useMistakes: false,
      inputMode: "voice",
      speed: 1,
      customTopic: null,
    })
    expect(normalizeConfig({ personaId: "james", topicId: "bad" })).toMatchObject({
      personaId: "james",
      topicId: "cafe",
    })
  })

  it("推荐位：bestFor 只引用存在的目的，且不是人人都被推荐", () => {
    const purposeIds = new Set(PURPOSES.map((p) => p.id))
    for (const persona of PERSONAS) {
      for (const pid of persona.bestFor) {
        expect(purposeIds.has(pid), `${persona.id}.bestFor 里有不存在的目的 ${pid}`).toBe(true)
      }
    }
    // 推荐位是「挑人」的钩子：如果每个人对每个目的都是推荐，等于没推荐
    const pairs = PURPOSES.length * PERSONAS.length
    const hits = PURPOSES.reduce(
      (n, p) => n + PERSONAS.filter((x) => isRecommended(x, p.id)).length,
      0,
    )
    expect(hits).toBeGreaterThan(0)
    expect(hits).toBeLessThan(pairs)
    // 每个目的至少有一个可用助教（哪怕不是推荐位）
    for (const p of PURPOSES) {
      expect(PERSONAS.some((x) => isRecommended(x, p.id)) || PERSONAS.length > 0).toBe(true)
    }
  })

  it("开场白不是空串，且带上场景英文名", () => {
    const line = buildOpeningLine(getTopic("cafe"), getLevel("a2"), getPersona("mia"))
    expect(line.trim().length).toBeGreaterThan(0)
    expect(line.toLowerCase()).toContain(getTopic("cafe").sceneEn.toLowerCase().slice(0, 6))
  })
})

describe("ai-talk · 模型返回解析", () => {
  const valid = {
    reply: "Sure! What size?",
    translation: "好的！要多大杯？",
    suggestions: ["A medium, please.", "Large, please.", "Small is fine."],
    correction: null,
    goals_done: [1],
    phase: "middle",
    tip: "说杯型时 medium/large 最自然",
  }

  it("裸 JSON 直接解析", () => {
    const r = parseTurnResult(JSON.stringify(valid), goals)
    expect(r.reply).toBe("Sure! What size?")
    expect(r.translation).toBe("好的！要多大杯？")
    expect(r.suggestions).toHaveLength(3)
    expect(r.goals[0].done).toBe(true)
    expect(r.goals[1].done).toBe(false)
    expect(r.phase).toBe("middle")
  })

  it("```json 围栏能剥掉", () => {
    const raw = "```json\n" + JSON.stringify(valid) + "\n```"
    expect(parseTurnResult(raw, goals).reply).toBe("Sure! What size?")
  })

  it("前后夹了闲聊也能截出 JSON 对象", () => {
    const raw = "好的，这是结果：\n" + JSON.stringify(valid) + "\n希望有帮助。"
    const r = parseTurnResult(raw, goals)
    expect(r.reply).toBe("Sure! What size?")
  })

  it("彻底不是 JSON 时，整段当 reply 而不是报错", () => {
    const r = parseTurnResult("Hello! How are you today?", goals)
    expect(r.reply).toBe("Hello! How are you today?")
    expect(r.suggestions).toEqual([])
    expect(r.goals.every((g) => !g.done)).toBe(true)
  })

  it("reply 缺失也退回原文，不产生空气泡", () => {
    const r = parseTurnResult(JSON.stringify({ translation: "只有译文" }), goals)
    expect(r.reply.trim().length).toBeGreaterThan(0)
  })

  it("goals_done 越界 / 类型错误时被丢弃，不越界崩", () => {
    const r = parseTurnResult(
      JSON.stringify({ ...valid, goals_done: [0, 99, "x", null] }),
      goals,
    )
    expect(r.goals).toHaveLength(3)
    expect(r.goals.every((g) => typeof g.done === "boolean")).toBe(true)
  })

  it("suggestions 超过 3 条要截断，空串要过滤", () => {
    const r = parseTurnResult(
      JSON.stringify({ ...valid, suggestions: ["a", "", "b", "c", "d"] }),
      goals,
    )
    expect(r.suggestions.length).toBeLessThanOrEqual(3)
    expect(r.suggestions.every((s) => s.trim().length > 0)).toBe(true)
  })

  it("extractJson：拿不到对象返回 null", () => {
    expect(extractJson("no json here")).toBeNull()
    expect(extractJson("")).toBeNull()
    expect(extractJson('{"a":1}')).toEqual({ a: 1 })
  })

  it("结算 JSON 解析：字段齐全时照原样给出", () => {
    const s = parseSummary(
      JSON.stringify({
        score: 82,
        verdict: "整体不错",
        strengths: ["a", "b", "c"],
        improvements: ["d"],
        phrases: [{ en: "Can I get a latte?", zh: "请给我一杯拿铁。" }],
      }),
    )
    expect(s?.score).toBe(82)
    expect(s?.verdict).toBe("整体不错")
    expect(s?.phrases?.[0]?.en).toContain("latte")
  })

  it("结算 JSON 全坏时返回 null，交给调用方兜底", () => {
    expect(parseSummary("完全不是 JSON")).toBeNull()
    expect(parseSummary(JSON.stringify({ score: "high" }))).toBeNull()
  })
})

describe("ai-talk · 离线兜底", () => {
  it("没有用户发言时也给一句可读的开场", () => {
    const r = buildLocalTurn(normalizeConfig({}), goals)
    expect(r.reply.trim().length).toBeGreaterThan(0)
    expect(r.goals).toHaveLength(3)
  })

  it("离线结算的分数在 10~95 之间，且说了越多越高", () => {
    const short: TalkMessage[] = [msg("user", "Hi.", 1)]
    const many: TalkMessage[] = Array.from({ length: 12 }, (_, i) =>
      msg(i % 2 === 0 ? "user" : "assistant", `line ${i}`, i),
    )
    const a = buildLocalSummary(short, goals)
    const b = buildLocalSummary(many, goals)
    expect(a.score).toBeGreaterThanOrEqual(10)
    expect(b.score).toBeLessThanOrEqual(95)
    expect(b.score).toBeGreaterThan(a.score)
    // 离线报告必须自己说明是估算，不能冒充模型评分
    expect(JSON.stringify(a)).toContain("离线")
  })

  it("目标全达成时离线分不会超过上限", () => {
    const all: TalkGoalState[] = goals.map((g) => ({ ...g, done: true }))
    const s = buildLocalSummary([msg("user", "hello", 1)], all)
    expect(s.score).toBeLessThanOrEqual(95)
  })
})
