import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import path from "node:path"
import {
  EXPLAIN_FIELDS,
  LOADING_COPY,
  QUOTA_TOOLTIP,
  isQuotaExhausted,
  markQuotaExhausted,
} from "@/lib/sentence-explain"
import type { SentenceKnowledge } from "@/types/course"

describe("sentence-explain 字段清单", () => {
  it("恰好 7 段，key 与 SentenceKnowledge 字段一一对应，顺序固定", () => {
    expect(EXPLAIN_FIELDS.map((f) => f.key)).toEqual([
      "chineseExplanation",
      "englishExplanation",
      "wordAnnotations",
      "grammarAnalysis",
      "cultureNotes",
      "usageScenarios",
      "relatedExamples",
    ])
  })

  it("标签与管理端 Drawer 同源并补「英文解释」", () => {
    expect(EXPLAIN_FIELDS.map((f) => f.label)).toEqual([
      "中文解释",
      "英文解释",
      "单词注解",
      "语法分析",
      "文化背景",
      "使用场景",
      "相关例句",
    ])
  })

  it("key 类型收窄为 SentenceKnowledge 的字段（编译期保证 string 取值）", () => {
    const keys: Array<keyof SentenceKnowledge> = EXPLAIN_FIELDS.map((f) => f.key)
    expect(keys).toHaveLength(7)
  })
})

describe("sentence-explain 文案", () => {
  it("首次生成 loading 文案预告 5–15 秒", () => {
    expect(LOADING_COPY).toBe("首次生成讲解中，约 5–15 秒…")
  })
})

describe("SentenceExplainPanel 组件（源码断言）", () => {
  const src = readFileSync(
    path.resolve(__dirname, "../components/home/learn/SentenceExplainPanel.tsx"),
    "utf8",
  )

  it("是客户端组件，复用既有错误映射与字段清单，不重造轮子", () => {
    expect(src).toContain('"use client"')
    expect(src).toContain('from "@/lib/knowledge-failure"')
    expect(src).toContain("describeKnowledgeFailure")
    expect(src).toContain('from "@/lib/sentence-explain"')
    expect(src).toContain("EXPLAIN_FIELDS")
    expect(src).toContain("LOADING_COPY")
  })

  it("请求契约：POST /api/knowledge/analyze，body 为 { sentence }", () => {
    expect(src).toContain('"/api/knowledge/analyze"')
    expect(src).toContain("method: \"POST\"")
    expect(src).toContain("JSON.stringify({ sentence: english })")
  })

  it("失败路径走 toast + 面板内错误块，canRetry 才给重试按钮", () => {
    expect(src).toContain("toast.error(")
    expect(src).toContain("explain-retry-btn")
    expect(src).toContain("state.canRetry")
  })

  it("请求带 30 秒超时兜底，超时走 timedOut 分支而不是网络故障文案", () => {
    expect(src).toContain("AbortSignal.timeout(30_000)")
    expect(src).toContain("{ timedOut }")
  })
})

describe("复习屏挂载（源码断言）", () => {
  const src = readFileSync(
    path.resolve(__dirname, "../components/home/learn/DictationPractice.tsx"),
    "utf8",
  )

  it("导入 SentenceExplainPanel", () => {
    expect(src).toContain('import { SentenceExplainPanel } from "@/components/home/learn/SentenceExplainPanel"')
  })

  it("挂在复习屏：门控含 variant === \"review\"，且位于 InlineSpeakingBar 与 WordDetailCard 之间", () => {
    const mount = src.indexOf('<SentenceExplainPanel')
    const speakingBar = src.indexOf("<InlineSpeakingBar")
    const wordCard = src.indexOf("<WordDetailCard")
    expect(mount).toBeGreaterThan(-1)
    expect(speakingBar).toBeGreaterThan(-1)
    expect(wordCard).toBeGreaterThan(-1)
    expect(mount).toBeGreaterThan(speakingBar)
    expect(mount).toBeLessThan(wordCard)
    // ReviewScreen 同时服务 learning 变体（:2908），讲解入口必须限定 review 变体
    expect(src).toContain('variant === "review" && !autoNext && sentence')
  })

  it("以 sentence.id 为 key 重置每句状态", () => {
    expect(src).toContain('key={sentence.id}')
  })
})

describe("额度置灰标记（lib 行为）", () => {
  it("初始未置灰；标记后当日生效、跨日失效", () => {
    expect(isQuotaExhausted()).toBe(false)
    markQuotaExhausted()
    expect(isQuotaExhausted()).toBe(true)
    expect(isQuotaExhausted("1999-1-1")).toBe(false)
  })
})

describe("额度用尽置灰（源码断言）", () => {
  const panelSrc = readFileSync(
    path.resolve(__dirname, "../components/home/learn/SentenceExplainPanel.tsx"),
    "utf8",
  )
  const cssSrc = readFileSync(
    path.resolve(__dirname, "../app/home/learn/practice.css"),
    "utf8",
  )

  it("tooltip 文案与产品口径逐字一致", () => {
    expect(QUOTA_TOOLTIP).toBe("今日讲解额度已用完")
  })

  it("429 + quota_exhausted 时记录置灰标记", () => {
    expect(panelSrc).toContain("if (res.status === 429 && hasQuotaCode(body)) markQuotaExhausted()")
    expect(panelSrc).toContain('hasQuotaCode } from "@/lib/knowledge-failure"')
  })

  it("按钮 disabled + 原生 title tooltip", () => {
    expect(panelSrc).toContain("disabled={quotaGone}")
    expect(panelSrc).toContain("title={quotaGone ? QUOTA_TOOLTIP : undefined}")
  })

  it("CSS 提供深浅两套置灰样式且禁用点击指针", () => {
    expect(cssSrc).toContain(".practice-shell .explain-toggle-btn[disabled]")
    expect(cssSrc).toContain('.practice-shell[data-theme="light"] .explain-toggle-btn[disabled]')
    expect(cssSrc).toContain("cursor: not-allowed")
  })
})
