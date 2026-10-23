/**
 * 小咪回复里的可点击操作。
 *
 * 两条底线：
 *   1. 链接由服务端按命中的站内手册**确定性**下发，模型不参与生成；
 *   2. 「领取体验会员」是就地动作（确认 → 调接口），不是让用户自己去翻页面。
 */
import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { SITE_KNOWLEDGE, selectKnowledgeActions } from "@/lib/site-knowledge"

const root = process.cwd()
const read = (p: string) => readFileSync(resolve(root, p), "utf8")
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")

describe("手册条目自带操作", () => {
  it("问体验会员 → claim-trial（带确认文案）+ 会员中心链接", () => {
    const actions = selectKnowledgeActions("怎么领取3天体验会员")
    const claim = actions.find((a) => a.id === "claim-trial")
    expect(claim).toBeTruthy()
    expect(claim?.confirm).toContain("确认领取")
    expect(actions.some((a) => a.href === "/home/membership")).toBe(true)
  })

  it("问价格 → 开通会员链接", () => {
    const actions = selectKnowledgeActions("年卡多少钱")
    expect(actions.some((a) => a.href === "/home/membership")).toBe(true)
  })

  it("按 id 去重且最多 3 个", () => {
    const actions = selectKnowledgeActions("体验会员 价格 时长 邀请 反馈")
    expect(actions.length).toBeLessThanOrEqual(3)
    const ids = actions.map((a) => a.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("没命中任何关键词时也给默认条目的操作（领取体验）", () => {
    const actions = selectKnowledgeActions("你好呀")
    expect(actions.some((a) => a.id === "claim-trial")).toBe(true)
  })

  it("每条操作要么有 href，要么是已知的就地动作", () => {
    for (const entry of SITE_KNOWLEDGE) {
      for (const a of entry.actions ?? []) {
        expect(Boolean(a.href) || a.id === "claim-trial").toBe(true)
      }
    }
  })
})

describe("接口与前端接线", () => {
  const api = stripComments(read("src/app/api/chat/route.ts"))
  const widget = stripComments(read("src/components/layout/AiChatWidget.tsx"))

  it("chat 接口返回 actions，且与提示词共用同一份命中结果", () => {
    expect(api).toContain("selectKnowledgeActions(message)")
    expect(api).toMatch(/return NextResponse\.json\(\{\s*reply,\s*actions,/)
  })

  it("前端渲染操作按钮，claim-trial 直接调领取接口", () => {
    expect(widget).toContain("msg.actions.map")
    expect(widget).toContain('action.id === "claim-trial"')
    expect(widget).toContain('fetch("/api/trial/claim"')
    expect(widget).toContain("markTrialClaimed()")
  })

  it("普通链接走 router.push 并关闭面板", () => {
    expect(widget).toContain("router.push(action.href)")
    expect(widget).toContain("setOpen(false)")
  })
})
