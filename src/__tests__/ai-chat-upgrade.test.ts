/**
 * AI 小咪「能答站内问题」这一轮改造的契约：
 *   · 站内手册按关键词检索（价格/额度全部来自事实源，不手写数字）；
 *   · 接口把手册与「用户此刻」注入系统提示，并在失败时退还免费次数；
 *   · 前端补齐建议问题、新对话、错误重试、额度显示；反馈不再放表单 ——
 *     小咪识别为反馈/建议时由服务端自动整理落库（via='ai'）；
 *   · 练习页（沉浸界面）的「问小咪」入口 **2026-11 已按用户要求移除**，
 *     面板只在非沉浸页打开（见下面的回归断言）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { formatYuan, PLANS } from "@/lib/pricing"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { selectSiteKnowledge, SITE_KNOWLEDGE } from "@/lib/site-knowledge"
import { checkRateLimit, peekRateLimit, releaseRateLimit } from "@/lib/rate-limit"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("站内手册：按问题挑条目", () => {
  it("问体验会员 → 命中 trial 条目", () => {
    const ids = selectSiteKnowledge("怎么领取 3 天体验会员？").map((e) => e.id)
    expect(ids).toContain("trial")
  })

  it("问价格 → 命中 pricing 条目，且数字与 lib/pricing 同源", () => {
    const hit = selectSiteKnowledge("月卡多少钱").find((e) => e.id === "pricing")
    expect(hit).toBeTruthy()
    const monthly = PLANS.find((p) => p.key === "monthly")!
    expect(hit!.body).toContain(formatYuan(monthly.firstAmount))
    expect(hit!.body).toContain(formatYuan(monthly.standardAmount))
    expect(hit!.body).not.toMatch(/\d+ 元/)
  })

  it("问免费时长 → 数字来自 lib/free-time（free-daily-time 条目）", () => {
    const hit = selectSiteKnowledge("免费用户每天能练多久").find((e) => e.id === "free-daily-time")
    expect(hit).toBeTruthy()
    expect(hit!.body).toContain(String(FREE_PRACTICE_MINUTES_PER_DAY))
  })

  it("混合提问（句数+体验会员）→ free-daily-time 必须命中", () => {
    // 线上翻车（2026-11，用户 b19074cc）：问题里混着「体验会员」时，trial 条目把
    // free-daily-time 挤出 top3，模型只能答「手册里没有规定」。
    const ids = selectSiteKnowledge("免费用户每节课能练多少句？体验会员呢").map((e) => e.id)
    expect(ids).toContain("free-daily-time")
  })

  it("免费额度正文必须正面回答「每节课/句数」，不能只括号带一句", () => {
    const entry = SITE_KNOWLEDGE.find((e) => e.id === "free-daily-time")!
    expect(entry.title).toContain("句数")
    expect(entry.body).toContain("每节课")
    expect(entry.body).toContain("不限句数")
    expect(entry.body).toContain(String(TRIAL_DAYS))
  })

  it("体验天数来自 lib/trial-days", () => {
    const hit = SITE_KNOWLEDGE.find((e) => e.id === "trial")!
    expect(hit.body).toContain(String(TRIAL_DAYS))
  })

  it("没命中关键词时回退到最常问的三条（不会把空手册丢给模型）", () => {
    const picked = selectSiteKnowledge("hello there")
    expect(picked.map((e) => e.id)).toEqual(["trial", "free-daily-time", "feedback"])
  })

  it("最多返回 3 条（控制 token）", () => {
    expect(selectSiteKnowledge("会员 价格 额度 钻石 邀请 反馈", 3)).toHaveLength(3)
  })
})

describe("chat 接口：注入手册与上下文，失败退额度", () => {
  const api = stripComments(read("src/app/api/chat/route.ts"))

  it("系统提示包含站内手册与用户此刻", () => {
    expect(api).toContain("selectSiteKnowledge(message)")
    expect(api).toContain("renderSiteKnowledge")
    expect(api).toContain("buildUserContext")
    expect(api).toContain("{{KNOWLEDGE}}")
    expect(api).toContain("{{CONTEXT}}")
  })

  it("接受页面上下文（只取站内路径）", () => {
    expect(api).toContain("body.page")
    expect(api).toContain('pageRaw.startsWith("/")')
  })

  it("失败不消耗免费次数（不再依赖内存桶的 release）", () => {
    // 额度改为 DB 计数：失败请求不会写 used_free_quota=1 的成功行，自然不消耗
    expect(api).not.toContain("releaseRateLimit(")
    expect(api).toContain("未消耗免费次数")
  })

  it("响应里带剩余额度（成功与 402 都带）", () => {
    expect(api).toContain("quota: quotaAfter")
    expect(api).toMatch(/quota: \{ limit: dailyFreeQuota, remaining: quotaBefore\.remaining \}/)
  })

  it("/api/auth/me 暴露 chat_quota（只读不消费）", () => {
    const me = stripComments(read("src/app/api/auth/me/route.ts"))
    expect(me).toContain("chat_quota")
    expect(me).toContain("getChatQuota")
    expect(me).not.toContain("peekRateLimit")
  })
})

describe("rate-limit：退还额度", () => {
  it("release 后剩余次数恢复，且不会退成负数", () => {
    const key = `test-${Math.random()}`
    expect(checkRateLimit("test-bucket", key, 2, 60_000).allowed).toBe(true)
    expect(checkRateLimit("test-bucket", key, 2, 60_000).allowed).toBe(true)
    expect(peekRateLimit("test-bucket", key, 2, 60_000).remaining).toBe(0)
    releaseRateLimit("test-bucket", key)
    expect(peekRateLimit("test-bucket", key, 2, 60_000).remaining).toBe(1)
    releaseRateLimit("test-bucket", key, 5)
    expect(peekRateLimit("test-bucket", key, 2, 60_000).remaining).toBe(2)
  })
})

describe("聊天面板：建议问题 / 新对话 / 重试 / 额度", () => {
  const widget = stripComments(read("src/components/layout/AiChatWidget.tsx"))

  it("空状态给按页面区分的建议问题", () => {
    expect(widget).toContain("suggestedQuestions")
    expect(widget).toContain("/home/membership")
    expect(widget).toContain("/home/learn/")
  })

  it("不放反馈表单：识别为反馈/建议由服务端自动整理落库（m04522）", () => {
    expect(widget).not.toContain("feedbackOpen")
    expect(widget).not.toContain("提交反馈")
    expect(widget).not.toContain("MessageSquarePlus")
    expect(widget).not.toContain('fetch("/api/feedback"')
  })

  it("chat 路由带 AI 整理反馈落库：标记块截取 + via='ai'", () => {
    const route = stripComments(read("src/app/api/chat/route.ts"))
    expect(route).toContain("extractAiFeedback")
    expect(route).toContain("【AI整理反馈】")
    expect(route).toContain('via: "ai"')
    expect(route).toContain("isFeedbackCategory")
  })

  it("有「新对话」与失败重试", () => {
    expect(widget).toContain("startNewChat")
    expect(widget).toContain("重试")
  })

  it("请求带上当前页面，并在响应后更新剩余次数", () => {
    expect(widget).toMatch(/page: pathname \?\? ""/)
    expect(widget).toContain("setQuota(data.quota as ChatQuota)")
  })

  it("额度显示在标题栏", () => {
    expect(widget).toMatch(/剩余 \{quota\.remaining\}\/\{quota\.limit\} 次/)
  })
})

describe("练习页不再有「问小咪」入口（2026-11 用户要求）", () => {
  it("讲解面板与看答案浮层都不再渲染问小咪，也不再请求打开小咪", () => {
    const panel = stripComments(read("src/components/home/learn/SentenceExplainPanel.tsx"))
    expect(panel).not.toContain("问小咪")
    expect(panel).not.toContain("requestOpenAiChat")

    const practice = stripComments(read("src/components/home/learn/DictationPractice.tsx"))
    expect(practice).not.toContain("问小咪")
    expect(practice).not.toContain("requestOpenAiChat")
  })

  it("看答案浮层页脚只剩快捷键提示，并被覆盖层改成靠右（space-between 会顶到左边）", () => {
    const practice = stripComments(read("src/components/home/learn/DictationPractice.tsx"))
    expect(practice).toContain("answer-panel-footer")
    expect(practice).toContain("footer-hint")
    expect(practice).not.toContain("footer-action")

    const tuning = read("src/app/home/learn/practice-ui-tuning.css")
    expect(tuning).toMatch(/\.practice-shell \.answer-panel-footer \{[^}]*justify-content: flex-end;/)
  })

  it("逃生门仍在：AiChatWidget 依旧订阅 requestOpenAiChat（别的页面组件还能叫出面板）", () => {
    const widget = stripComments(read("src/components/layout/AiChatWidget.tsx"))
    expect(widget).toContain("subscribeOpenAiChat")
  })
})

/**
 * 2026-11 用户要求：「AI 小咪对话过多要折叠，点击顶部的更多才能加载出来」。
 *
 * 小咪的对话是持久化在 localStorage 的，聊几天之后一打开就是几十上百条，
 * 既卡又得一路往下翻。所以默认只渲染最近 CHAT_PAGE 条，更早的折叠到顶部
 * 「更多」按钮后面。
 */
describe("小咪对话折叠", () => {
  const widget = stripComments(read("src/components/layout/AiChatWidget.tsx"))

  it("有一个固定的每屏条数，且默认只渲染最近这么多条", () => {
    expect(widget).toMatch(/const CHAT_PAGE = \d+/)
    expect(widget).toContain("useState(CHAT_PAGE)")
    // 从末尾往前切：新消息进来窗口自动跟着走，不用在每条路径上手工调
    expect(widget).toContain("messages.slice(hiddenCount)")
    expect(widget).toMatch(/const hiddenCount = Math\.max\(0, messages\.length - visibleCount\)/)
  })

  it("顶部「更多」按钮显示还有多少条，点一次多加载一屏", () => {
    expect(widget).toContain("更多（还有 {hiddenCount} 条）")
    expect(widget).toMatch(/setVisibleCount\(\(c\) => c \+ CHAT_PAGE\)/)
    // 没有历史可折叠时不渲染按钮
    expect(widget).toContain("hiddenCount > 0 &&")
  })

  it("开始新对话会把折叠重置（否则新会话一进来就带着上一轮的展开量）", () => {
    const start = widget.slice(widget.indexOf("function startNewChat"))
    expect(start.slice(0, 220)).toContain("setVisibleCount(CHAT_PAGE)")
  })

  it("渲染用的是折叠后的窗口，不是全量 messages", () => {
    expect(widget).toContain("{visibleMessages.map(")
    expect(widget).not.toContain("{messages.map((msg, i) => (")
  })
})
