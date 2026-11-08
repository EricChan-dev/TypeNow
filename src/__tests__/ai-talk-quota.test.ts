import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  FREE_AI_TALK_PER_DAY,
  PRO_AI_TALK_PER_DAY,
  aiTalkQuotaExhaustedMessage,
} from "@/lib/membership-benefits"

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), "utf8")

describe("AI 口语对话每日额度", () => {
  it("免费 3 局 / 会员 20 局，和会员权益文案同源", () => {
    expect(FREE_AI_TALK_PER_DAY).toBe(3)
    expect(PRO_AI_TALK_PER_DAY).toBe(20)
  })

  it("额度用完文案区分免费与会员", () => {
    expect(aiTalkQuotaExhaustedMessage(false)).toContain("每天 3 次")
    expect(aiTalkQuotaExhaustedMessage(false)).toContain("会员")
    expect(aiTalkQuotaExhaustedMessage(true)).toContain("会员每天 20 次")
  })

  it("turn 路由：登录后按 conversationId 只记一局，超额 429", () => {
    const src = read("src/app/api/ai-talk/turn/route.ts")
    expect(src).toContain("getSession")
    expect(src).toContain("getUsedAiTalkToday")
    expect(src).toContain("recordAiTalkConversation")
    expect(src).toContain("status: 429")
    expect(src).toContain("history.some((m) => m.role === \"user\")")
  })

  it("首页统计与每日任务都改用 AI 口语对话", () => {
    expect(read("src/app/api/home/stats/route.ts")).toContain("aiTalkLogs")
    const home = read("src/components/home/HomeClientA.tsx")
    expect(home).toContain("aiTalkToday")
    expect(home).toContain("和 AI 口语聊 1 局")
    expect(home).not.toContain("跟读 1 句练发音")
  })

  it("会员页与用户菜单不再把 AI 评测当成 AI 口语权益", () => {
    const plans = read("src/app/home/membership/MembershipPlans.tsx")
    expect(plans).toContain("AI 口语对话每天")
    expect(read("src/components/home/UserMenu.tsx")).toContain("AI 口语对话已解锁")
  })
})
