import { describe, it, expect } from "vitest"
import {
  AUTO_REPLY_RULES,
  FALLBACK_REPLY,
  MAIN_MENU,
  MENU_ANSWERS,
  decideAutoReply,
} from "@/lib/wecom-kf-auto-reply"
import type { WecomKfIncomingMessage } from "@/lib/wecom-kf"

function text(content: string): WecomKfIncomingMessage {
  return {
    msgid: "m1",
    open_kfid: "wkA",
    external_userid: "wmUser",
    msgtype: "text",
    text: { content },
  }
}

describe("wecom-kf-auto-reply: 关键词规则", () => {
  it("问价格命中价格规则", () => {
    const d = decideAutoReply(text("你们会员多少钱一年"))
    expect(d.kind).toBe("text")
    if (d.kind === "text") {
      expect(d.ruleId).toBe("price")
      expect(d.text).toContain("会员中心")
    }
  })

  it("转人工优先于退款条款（用户明确要人时先叫人）", () => {
    const d = decideAutoReply(text("我要退款，转人工"))
    expect(d.kind).toBe("text")
    if (d.kind === "text") {
      expect(d.ruleId).toBe("human")
      expect(d.text).toContain("人工")
    }
  })

  it("英文关键词大小写不敏感", () => {
    const d = decideAutoReply(text("HELLO"))
    expect(d.kind).toBe("menu")
  })

  it("完全没命中走兜底话术", () => {
    const d = decideAutoReply(text("今天天气怎么样"))
    expect(d).toMatchObject({ kind: "text", ruleId: "fallback", text: FALLBACK_REPLY })
  })

  it("空文本不回复", () => {
    expect(decideAutoReply(text("   ")).kind).toBe("none")
  })
})

describe("wecom-kf-auto-reply: 菜单", () => {
  it("发「菜单」回主菜单，且菜单项 id 都有对应答案", () => {
    const d = decideAutoReply(text("菜单"))
    expect(d.kind).toBe("menu")
    if (d.kind === "menu") {
      expect(d.menu.items.length).toBeGreaterThanOrEqual(4)
      for (const item of d.menu.items) {
        expect(item.id.startsWith("menu:")).toBe(true)
        expect(MENU_ANSWERS[item.id], `菜单项 ${item.id} 缺少答案`).toBeTruthy()
      }
    }
  })

  it("点菜单回传 msgmenu.id 时直接给答案，无需记住状态", () => {
    const d = decideAutoReply({
      msgid: "m2",
      msgtype: "msgmenu",
      msgmenu: { id: "menu:refund", content: "如何退款" },
    })
    expect(d).toMatchObject({ kind: "text", ruleId: "menu:refund" })
    if (d.kind === "text") expect(d.text).toBe(MENU_ANSWERS["menu:refund"])
  })

  it("点了未知菜单项不乱答", () => {
    const d = decideAutoReply({ msgid: "m3", msgtype: "msgmenu", msgmenu: { id: "menu:unknown" } })
    expect(d.kind).toBe("none")
  })

  it("event 消息不自动搭话（避免一进会话就弹菜单）", () => {
    const d = decideAutoReply({
      msgid: "m4",
      msgtype: "event",
      event: { event_type: "enter_session" },
    })
    expect(d).toEqual({ kind: "none", reason: "event" })
  })
})

describe("wecom-kf-auto-reply: 规则表本身", () => {
  it("每条规则都有可用的关键词与回复，且 id 唯一", () => {
    const ids = new Set<string>()
    for (const rule of AUTO_REPLY_RULES) {
      expect(rule.keywords.length).toBeGreaterThan(0)
      expect(rule.reply.trim().length).toBeGreaterThan(10)
      expect(ids.has(rule.id)).toBe(false)
      ids.add(rule.id)
    }
  })

  it("主菜单 head_content 不为空（企业微信要求必填）", () => {
    expect(MAIN_MENU.headContent.trim().length).toBeGreaterThan(0)
    expect(MAIN_MENU.items.length).toBeGreaterThan(0)
  })
})
