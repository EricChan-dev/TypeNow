/**
 * 「免费额度提示必须带动作」—— 2026-10 用户反馈。
 *
 * 原话：像「免费账户每节课可试学前 5 句，开通会员解锁全部内容」这种地方，
 * 只陈述限制、不给按钮，等于把用户晾在原地。要求是每一处都挂上
 * 「免费领 3 天体验会员 / 开通会员」的引导。
 *
 * 这些提示落在 5 个互不相干的组件里（课程详情、句子讲解、内联跟读、口语模式、
 * AI 小咪），且都依赖真实点击/接口，node 环境跑不起来 —— 沿用仓库惯用做法，
 * 用源码契约钉住「这些地方确实挂了 UpgradeCta」。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("UpgradeCta：免责限制旁的统一引导", () => {
  const cta = stripComments(read("src/components/home/UpgradeCta.tsx"))

  it("已开通会员不渲染（不给付费用户看广告）", () => {
    expect(cta).toMatch(/if \(!status \|\| status\.isPro\) return null/)
  })

  it("未领取体验时同时给「免费领」与「开通会员」", () => {
    expect(cta).toContain("status.trialAvailable")
    expect(cta).toContain("TrialClaimButton")
    expect(cta).toContain('href="/home/membership"')
  })
})

describe("课程详情不放体验领取（2026-10-21 用户要求）", () => {
  const cta = stripComments(read("src/components/home/UpgradeCta.tsx"))

  it("UpgradeCta 支持 hideClaim：trialAvailable 时也不渲染领取", () => {
    expect(cta).toMatch(/status\.trialAvailable && !hideClaim/)
  })

  it("课程详情调用传了 hideClaim（只留开通会员）", () => {
    const src = stripComments(read("src/components/home/courses/CourseDetailClient.tsx"))
    expect(src).toMatch(/<UpgradeCta[\s\S]*?hideClaim/)
  })

  it("其余四处不受影响（不传 hideClaim，体验领取保留）", () => {
    for (const file of [
      "src/components/home/learn/SentenceExplainPanel.tsx",
      "src/components/home/learn/InlineSpeakingBar.tsx",
      "src/components/home/learn/SpeakingPractice.tsx",
      "src/components/layout/AiChatWidget.tsx",
    ]) {
      expect(stripComments(read(file))).not.toContain("hideClaim")
    }
  })
})

describe("五处免费额度提示都挂上了引导", () => {
  const cases: Array<[string, string]> = [
    ["课程详情 · 试学提示", "src/components/home/courses/CourseDetailClient.tsx"],
    ["句子讲解 · 额度用尽", "src/components/home/learn/SentenceExplainPanel.tsx"],
    ["内联跟读 · 额度用尽", "src/components/home/learn/InlineSpeakingBar.tsx"],
    ["口语模式 · 额度用尽", "src/components/home/learn/SpeakingPractice.tsx"],
    ["AI 小咪 · 钻石不足", "src/components/layout/AiChatWidget.tsx"],
  ]
  for (const [label, file] of cases) {
    it(label, () => {
      const src = stripComments(read(file))
      expect(src).toContain("UpgradeCta")
      expect(src).toMatch(/<UpgradeCta/)
    })
  }
})

describe("失败视图用 needUpgrade 区分「额度用尽」与「临时故障」", () => {
  it("句子讲解 429 额度用尽才置位，限流不置位", () => {
    const src = stripComments(read("src/lib/knowledge-failure.ts"))
    expect(src).toMatch(/needUpgrade: quotaExhausted/)
  })

  it("跟读评分 429 置位", () => {
    const src = stripComments(read("src/lib/pronunciation.ts"))
    const at = src.indexOf('title: "今日评分次数已用完"')
    expect(at).toBeGreaterThan(-1)
    expect(src.slice(at, at + 300)).toContain("needUpgrade: true")
  })

  it("网络失败/超时不会把技术问题卖成付费墙", () => {
    const src = stripComments(read("src/lib/pronunciation.ts"))
    const network = src.indexOf('title: "网络连接失败"')
    expect(network).toBeGreaterThan(-1)
    expect(src.slice(network, network + 200)).not.toContain("needUpgrade")
  })
})
