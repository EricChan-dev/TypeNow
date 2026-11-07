import { describe, it, expect, beforeEach, vi } from "vitest"

/**
 * 用假的 fetch 跑一遍「拉取 → 回复 → 存 cursor」。
 *
 * 真实链路要企业微信的 token 与公网回调，本地不可能跑；而这段逻辑最怕的是
 * 重复回复（cursor 没存住）与漏回复（失败也把 cursor 推走了），所以用
 * 可控的假响应把这两件事钉住。
 */

vi.mock("@/lib/llm", () => ({
  llmCall: vi.fn(async () => "测试回复：年卡 199 元。"),
}))

import { processKfEvents } from "@/lib/kf-process"
import { loadKfState, saveKfState } from "@/lib/kf-state"

const sent: { touser: string; content: string }[] = []
let syncCalls = 0
let nextMessages: unknown[] = []
let nextCursor = "cursor-2"

function json(body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }) as Response)
}

beforeEach(async () => {
  vi.clearAllMocks()
  sent.length = 0
  syncCalls = 0
  nextMessages = []
  nextCursor = "cursor-2"
  process.env.WECHAT_KF_CORP_ID = "wwtest"
  process.env.WECHAT_KF_SECRET = "secret"
  process.env.WECHAT_KF_TOKEN = "token"
  process.env.WECHAT_KF_ENCODING_AES_KEY = "a".repeat(43)
  delete process.env.WECHAT_KF_SERVICER

  await saveKfState({ cursor: "cursor-1", replied: [] })

  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/gettoken")) return json({ errcode: 0, access_token: "at", expires_in: 7200 })
      if (url.includes("/kf/sync_msg")) {
        syncCalls++
        const body = JSON.parse(String(init?.body ?? "{}")) as { cursor?: string }
        // 第一次（cursor-1）给消息，第二次（cursor-2）给空 —— 模拟"拉完了"
        if (body.cursor === "cursor-1" && nextMessages.length) {
          return json({ errcode: 0, next_cursor: nextCursor, has_more: 0, msg_list: nextMessages })
        }
        return json({ errcode: 0, next_cursor: body.cursor ?? "", has_more: 0, msg_list: [] })
      }
      if (url.includes("/kf/send_msg")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as {
          touser: string
          text: { content: string }
        }
        sent.push({ touser: body.touser, content: body.text.content })
        return json({ errcode: 0 })
      }
      return json({ errcode: 0 })
    }),
  )
})

function customerText(content: string, msgid = "msg-1", externalUserId = "u-1") {
  return {
    msgid,
    open_kfid: "wk-1",
    external_userid: externalUserId,
    send_time: 1,
    origin: 0,
    msgtype: "text",
    text: { content },
  }
}

describe("微信客服消息流", () => {
  it("客户发一条文本 → 回一条 → cursor 前移", async () => {
    nextMessages = [customerText("年卡多少钱")]
    const r1 = await processKfEvents()
    expect(r1.replied).toBe(1)
    expect(sent).toHaveLength(1)
    expect(sent[0].touser).toBe("u-1")
    expect(sent[0].content).toContain("199")

    const state = await loadKfState()
    expect(state.cursor).toBe("cursor-2")
    expect(state.replied).toContain("msg-1")

    // 再跑一次：cursor 已前移，不该重复回
    const r2 = await processKfEvents()
    expect(r2.replied).toBe(0)
    expect(sent).toHaveLength(1)
  })

  it("同事手动发过的消息（origin=2）和系统事件不回复", async () => {
    nextMessages = [
      { ...customerText("同事的回复", "msg-2"), origin: 2 },
      { ...customerText("", "msg-3"), msgtype: "event", text: undefined },
    ]
    const r = await processKfEvents()
    expect(r.replied).toBe(0)
    expect(sent).toHaveLength(0)
  })

  it("退款/发票这类关键词不经过模型，直接给人工入口", async () => {
    const { llmCall } = await import("@/lib/llm")
    nextMessages = [customerText("我要退款", "msg-4", "u-4")]
    const r = await processKfEvents()
    expect(r.replied).toBe(1)
    expect(sent[0].content).toContain("人工")
    // 没有问模型
    expect((llmCall as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(0)
  })

  it("同一批消息重复推送时只回一次（memory 去重）", async () => {
    nextMessages = [customerText("错题怎么复习", "msg-5", "u-5")]
    await processKfEvents()
    // 手工把 cursor 退回去，模拟状态丢失后微信重推
    await saveKfState({ cursor: "cursor-1", replied: ["msg-5"] })
    const r = await processKfEvents()
    expect(r.replied).toBe(0)
    expect(sent).toHaveLength(1)
  })
})
