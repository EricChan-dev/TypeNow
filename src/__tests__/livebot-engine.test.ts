import { describe, it, expect } from "vitest"
import { LivebotEngine } from "@/lib/livebot/engine"
import { CAROUSEL_POOLS, KEYWORD_GROUPS } from "@/lib/livebot/presets"
import { sanitizeLiveReply } from "@/lib/livebot/safety"

describe("LivebotEngine 双阶段策略与安全阀", () => {
  it("新号起号期（cold_start）：默认不刷进场欢迎，问软件也只答方法并引导点关注、绝不提粉丝群", () => {
    let now = 1_000_000
    const engine = new LivebotEngine({
      stage: "cold_start",
      persona: "mom",
      previewOnly: false,
      now: () => now,
      rng: () => 0,
    })

    const enterRes = engine.decide({ type: "enter", user: "阿强", text: "进入了直播间", ts: now })
    expect(enterRes.action).toBe("skip")

    now += 20_000
    const askApp = engine.decide({ type: "chat", user: "宝妈小美", text: "主播这是什么软件呀？", ts: now })
    expect(askApp.action).toBe("send")
    if (askApp.action === "send") {
      expect(askApp.text).not.toContain("粉丝群")
      expect(askApp.text).toContain("关注")
    }
  })

  it("稳定引流期（traffic_convert）：问软件引导左上角头像进粉丝群，问学段抛反问拉停留", () => {
    let now = 1_000_000
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "teacher",
      previewOnly: false,
      now: () => now,
      rng: () => 0,
    })

    const r1 = engine.decide({ type: "chat", user: "王姐", text: "请问电脑和平板怎么练？", ts: now })
    expect(r1.action).toBe("send")
    if (r1.action === "send") {
      expect(r1.text).toContain("粉丝群")
    }

    now += 15_000
    const r2 = engine.decide({ type: "chat", user: "李哥", text: "初二同步教材有吗", ts: now })
    expect(r2.action).toBe("send")
    if (r2.action === "send") {
      expect(r2.text).toMatch(/年级|单词|句子/)
    }
  })

  it("英文缩写词边界保护：KET/PET 正常命中，但 market/carpet 等普通英文单词不误触", () => {
    let now = 1_000_000
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "teacher",
      previewOnly: false,
      now: () => now,
      rng: () => 0,
    })

    const rMarket = engine.decide({ type: "chat", user: "学友A", text: "market 这个词怎么读", ts: now })
    expect(rMarket.action).toBe("delegate_ai")

    now += 10_000
    const rCarpet = engine.decide({ type: "chat", user: "学友B", text: "clean the carpet 对不对", ts: now })
    expect(rCarpet.action).toBe("delegate_ai")

    now += 10_000
    const rKet = engine.decide({ type: "chat", user: "学友C", text: "孩子备考KET能练吗", ts: now })
    expect(rKet.action).toBe("send")
    if (rKet.action === "send") {
      expect(rKet.source).toBe("keyword:grade_textbook")
    }

    now += 15_000
    const rPet = engine.decide({ type: "chat", user: "学友D", text: "考pet怎么准备", ts: now })
    expect(rPet.action).toBe("send")
    if (rPet.action === "send") {
      expect(rPet.source).toBe("keyword:grade_textbook")
    }
  })

  it("未命中本地关键词的普通聊天返回 delegate_ai，并发窗口内防重且在 finalizeReply 时才提交限流门禁", () => {
    let now = 1_000_000
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "mom",
      previewOnly: false,
      now: () => now,
    })

    const res1 = engine.decide({ type: "chat", user: "小张", text: "孩子总是不愿意开口读英语怎么办", ts: now })
    expect(res1).toEqual({
      action: "delegate_ai",
      user: "小张",
      message: "孩子总是不愿意开口读英语怎么办",
    })

    // 同一秒涌入第二条普通聊天：受 lastAiDelegatedAt (8s) 并发保护，返回 ai_inflight 避免并发打爆接口
    now += 500
    const res2 = engine.decide({ type: "chat", user: "小王", text: "每天练多久比较合适呢", ts: now })
    expect(res2).toEqual({ action: "skip", reason: "ai_inflight" })

    // 但由于 delegate_ai 尚未消耗全局发言冷却，此时若有精准关键词提问仍可立即秒回
    now += 500
    const kwRes = engine.decide({ type: "chat", user: "小赵", text: "这是什么软件", ts: now })
    expect(kwRes.action).toBe("send")

    // 等全局间隔过去 + AI 并发锁过期，再次触发 AI 并完成 finalizeReply 提交 ai_chat 冷却
    now += 12_000
    const res3 = engine.decide({ type: "chat", user: "小刘", text: "早上背课文好还是晚上好", ts: now })
    expect(res3.action).toBe("delegate_ai")

    now += 1_000
    const finalAi = engine.finalizeReply("@小刘 早晚各花十分钟复盘最稳妥～", "ai", "ai_chat")
    expect(finalAi.action).toBe("send")

    // AI 刚真正发出回复后，15s 内再次触发 AI 应受 ai_chat 冷却拦截
    now += 11_000
    const res4 = engine.decide({ type: "chat", user: "小孙", text: "背完课文怎么默写", ts: now })
    expect(res4).toEqual({ action: "skip", reason: "cooldown" })
  })

  it("自消息回显抑制：刚发出的文本 15s 内在聊天区回显时绝不自我触发", () => {
    const now = 1_000_000
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "mom",
      previewOnly: false,
      now: () => now,
    })
    engine.recordSentText("欢迎来到直播间一起练英语", now)
    const echo = engine.decide({
      type: "chat",
      user: "我的老号",
      text: "欢迎来到直播间一起练英语",
      ts: now + 2000,
    })
    expect(echo).toEqual({ action: "skip", reason: "self_echo" })
  })

  it("试看预演模式（previewOnly: true）产出 preview 而不真实下发", () => {
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "mom",
      previewOnly: true,
      now: () => 1_000_000,
    })
    const r = engine.decide({ type: "chat", user: "小丽", text: "多少钱一年", ts: 1_000_000 })
    expect(r.action).toBe("preview")
    if (r.action === "preview") {
      expect(r.text).toContain("粉丝群")
    }
  })

  it("预设话术自检：KEYWORD_GROUPS 与 CAROUSEL_POOLS 中每一条预设均零违禁、零改写干净通过 sanitizeLiveReply", () => {
    for (const group of KEYWORD_GROUPS) {
      for (const reply of [...group.coldStartReplies, ...group.convertReplies]) {
        const res = sanitizeLiveReply(reply)
        expect(res, `KEYWORD_GROUPS[${group.id}] 未干净通过: ${reply}`).toEqual({
          blocked: false,
          rewritten: false,
          text: reply.trim(),
        })
      }
    }

    for (const [stage, pool] of Object.entries(CAROUSEL_POOLS)) {
      expect(pool.length).toBeGreaterThan(0)
      for (const line of pool) {
        const res = sanitizeLiveReply(line)
        expect(res, `CAROUSEL_POOLS[${stage}] 未干净通过: ${line}`).toEqual({
          blocked: false,
          rewritten: false,
          text: line.trim(),
        })
      }
    }
  })

  it("冷场轮播、指纹去重、黑名单与硬违禁阻断保护协同生效", () => {
    let now = 1_000_000
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "leader",
      previewOnly: false,
      blacklistUsers: ["同行捣乱号"],
      now: () => now,
      rng: () => 0,
    })

    // 黑名单用户直接跳过
    expect(
      engine.decide({ type: "chat", user: "同行捣乱号", text: "这是什么软件", ts: now }),
    ).toEqual({ action: "skip", reason: "blacklist" })

    // 5s 内完全相同事件去重
    const firstGift = engine.decide({
      type: "gift",
      user: "热心学友",
      gift: { name: "小心心", count: 1 },
      ts: now,
    })
    expect(firstGift.action).toBe("send")
    expect(
      engine.decide({
        type: "gift",
        user: "热心学友",
        gift: { name: "小心心", count: 1 },
        ts: now + 1000,
      }),
    ).toEqual({ action: "skip", reason: "duplicate" })

    // 刚发过消息 45s 内直播间活跃，不插播暖场轮播
    now += 20_000
    expect(engine.nextCarouselDecision()).toEqual({ action: "skip", reason: "room_active" })

    // 超过 45s 冷场后触发暖场轮播
    now += 30_000
    const carousel = engine.nextCarouselDecision()
    expect(carousel.action).toBe("send")

    // AI 若偶发吐出硬违禁词，finalizeReply 拦截为 blocked 且不消耗限流配额
    now += 20_000
    const blocked = engine.finalizeReply("这套方法全国第一学完必过", "ai", "ai_chat")
    expect(blocked).toEqual({ action: "blocked", reason: "banned_word", hitWord: "全国第一" })
  })
})
