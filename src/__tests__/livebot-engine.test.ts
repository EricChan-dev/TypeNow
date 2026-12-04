import { describe, it, expect } from "vitest"
import { LivebotEngine } from "@/lib/livebot/engine"
import {
  CAROUSEL_POOLS,
  KEYWORD_GROUPS,
  QUICK_MANUAL_CHIPS,
  WARMUP_PRESETS,
  WELCOME_PRESETS,
  parseCustomKeywordRules,
} from "@/lib/livebot/presets"
import { COLD_START_EXTRA_BANNED, sanitizeLiveReply } from "@/lib/livebot/safety"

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
      rng: () => 0,
    })
    const r = engine.decide({ type: "chat", user: "小丽", text: "多少钱一年", ts: 1_000_000 })
    expect(r.action).toBe("preview")
    if (r.action === "preview") {
      expect(r.text).toMatch(/粉丝群|抖音群/)
    }
  })

  it("预设话术自检：KEYWORD_GROUPS 与 CAROUSEL_POOLS 中每一条预设均零违禁、零改写干净通过 sanitizeLiveReply", () => {
    for (const group of KEYWORD_GROUPS) {
      for (const reply of group.coldStartReplies) {
        const res = sanitizeLiveReply(reply, COLD_START_EXTRA_BANNED)
        expect(res, `KEYWORD_GROUPS[${group.id}].coldStartReplies 未干净通过: ${reply}`).toEqual({
          blocked: false,
          rewritten: false,
          text: reply.trim(),
        })
      }
      for (const reply of group.convertReplies) {
        const res = sanitizeLiveReply(reply)
        expect(res, `KEYWORD_GROUPS[${group.id}].convertReplies 未干净通过: ${reply}`).toEqual({
          blocked: false,
          rewritten: false,
          text: reply.trim(),
        })
      }
    }

    for (const [stage, pool] of Object.entries(CAROUSEL_POOLS)) {
      expect(pool.length).toBeGreaterThan(0)
      const extra = stage === "cold_start" ? COLD_START_EXTRA_BANNED : []
      for (const line of pool) {
        const res = sanitizeLiveReply(line, extra)
        expect(res, `CAROUSEL_POOLS[${stage}] 未干净通过: ${line}`).toEqual({
          blocked: false,
          rewritten: false,
          text: line.trim(),
        })
      }
    }

    // 起号期 AI 输出若带引流词或柔化后落入粉丝群，finalizeReply(source="ai") 同样拦截
    const coldEngine = new LivebotEngine({
      stage: "cold_start",
      persona: "mom",
      previewOnly: false,
      now: () => 1_000_000,
    })
    expect(coldEngine.finalizeReply("@小美 去网站看看吧", "ai", "ai_chat")).toMatchObject({
      action: "blocked",
      reason: "banned_word",
    })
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

  it("异步 AI 飞行期间若插队触发本地秒回，finalizeReply 二次校验门禁拦截连发刷屏，手动发送与空值 patch 不受影响", () => {
    let now = 0
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "mom",
      previewOnly: false,
      blacklistUsers: ["初始黑名单"],
      now: () => now,
      rng: () => 0,
    })

    // updateOptions 传入 undefined 字段不应抹掉已有默认数组
    engine.updateOptions({ blacklistUsers: undefined, welcomeOverride: true })
    expect(
      engine.decide({ type: "chat", user: "初始黑名单", text: "什么软件", ts: now }),
    ).toEqual({ action: "skip", reason: "blacklist" })

    // t0 = 0：普通提问进入 delegate_ai 异步飞行
    const d1 = engine.decide({ type: "chat", user: "学友甲", text: "孩子背课文总是走神咋办", ts: now })
    expect(d1.action).toBe("delegate_ai")

    // t0 + 500ms：另一位观众问精准关键词，本地立即秒回并刷新 lastGlobalAt = 500
    now = 500
    const kw = engine.decide({ type: "chat", user: "学友乙", text: "请问这是什么软件", ts: now })
    expect(kw.action).toBe("send")

    // t0 + 1000ms：飞行中的 AI 请求返回，finalizeReply 二次检查发现距上一条不足 10s，返回 global_interval 拒绝连发
    now = 1000
    const aiLate = engine.finalizeReply("@学友甲 可以试试遮住英文敲句子集中注意力～", "ai", "ai_chat")
    expect(aiLate).toEqual({ action: "skip", reason: "global_interval" })

    // 主播手动插话不传 keyForGate，不受自动限流门禁阻塞
    const manual = engine.finalizeReply("刚进来的家人可以先听一下当前这句拆解～", "manual")
    expect(manual.action).toBe("send")
  })

  it("分钟级上限（minute_cap）：cold_start 60s 内发满 4 条后第 5 条触发 minute_cap，满 60s 窗口重置后恢复", () => {
    let now = 0
    const engine = new LivebotEngine({
      stage: "cold_start",
      persona: "teacher",
      previewOnly: false,
      now: () => now,
      rng: () => 0,
    })

    expect(engine.decide({ type: "chat", user: "u1", text: "什么软件", ts: now }).action).toBe("send")

    // t = 0 发送后，t = 5000 应正确被 lastGlobalAt (0 !== null) 的 global_interval 拦截
    now = 5_000
    expect(engine.decide({ type: "chat", user: "u1b", text: "初二能练吗", ts: now })).toEqual({
      action: "skip",
      reason: "global_interval",
    })

    now = 15_000
    expect(engine.decide({ type: "chat", user: "u2", text: "初二能练吗", ts: now }).action).toBe("send")

    now = 30_000
    expect(engine.decide({ type: "chat", user: "u3", text: "单词记不住", ts: now }).action).toBe("send")

    now = 45_000
    expect(engine.decide({ type: "chat", user: "u4", text: "多少钱", ts: now }).action).toBe("send")

    // 第 59s（仍在首个 60s 窗口内）：第 5 条被 minute_cap 拦截
    now = 59_000
    expect(
      engine.decide({ type: "gift", user: "u5", gift: { name: "棒棒糖", count: 1 }, ts: now }),
    ).toEqual({ action: "skip", reason: "minute_cap" })

    // 满 60s 进入下一分钟窗口且距 45s 已满 15s 全局间隔：恢复正常发送
    now = 60_000
    expect(
      engine.decide({ type: "gift", user: "u6", gift: { name: "棒棒糖", count: 1 }, ts: now }).action,
    ).toBe("send")
  })

  it("全面场控配置：AI开关、自定义关键词、自定义短欢迎语、定时暖场开关与公屏活跃暂停", () => {
    let now = 100_000
    const customRules = parseCustomKeywordRules(
      "键盘|哪买 => 键盘在橱窗哦✨\n赚米|合伙人 => 点左上角头像进粉丝群",
    )
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "mom",
      previewOnly: false,
      aiEnabled: false,
      keywordEnabled: true,
      customKeywordRules: customRules,
      welcomeOverride: true,
      welcomeTemplates: ["欢迎{昵称}👋"],
      carouselEnabled: true,
      carouselIntervalSec: 45,
      carouselLines: ["键盘好好看", "怎么玩呢"],
      carouselMode: "sequential",
      pauseCarouselWhenActive: true,
      now: () => now,
      rng: () => 0,
    })

    // 1. 自定义短欢迎语替换 {昵称}
    const w = engine.decide({ type: "enter", user: "小美", text: "来了", ts: now })
    expect(w).toMatchObject({ action: "send", text: "欢迎小美👋" })

    // 2. 自定义关键词优先命中
    now += 15_000
    const ck = engine.decide({ type: "chat", user: "老王", text: "这个键盘哪买的呀", ts: now })
    expect(ck).toMatchObject({ action: "send", text: "@老王 键盘在橱窗哦✨" })

    // 3. 公屏 30s 内刚有观众聊天，定时暖场自动暂停不硬插话
    now += 15_000
    expect(engine.nextCarouselDecision()).toEqual({ action: "skip", reason: "room_active" })

    // 4. 超过 45s 无新发言与互动，定时暖场正常按自定义话术发出
    now += 35_000
    expect(engine.nextCarouselDecision()).toMatchObject({ action: "send", text: "键盘好好看" })

    // 5. AI 关闭时普通聊天不触发 delegate_ai
    now += 15_000
    expect(engine.decide({ type: "chat", user: "路人甲", text: "今天天气不错", ts: now })).toEqual({
      action: "skip",
      reason: "ai_disabled",
    })

    // 6. 关闭定时暖场后 nextCarouselDecision 跳过，但手动 force 仍可发
    engine.updateOptions({ carouselEnabled: false })
    now += 60_000
    expect(engine.nextCarouselDecision()).toEqual({ action: "skip", reason: "carousel_disabled" })
    expect(engine.nextCarouselDecision({ force: true })).toMatchObject({
      action: "send",
      text: "怎么玩呢",
    })

    // 7. 所有默认暖场预设、快捷胶囊与极简欢迎语均简短自然且零违禁通过安全盾
    for (const preset of Object.values(WARMUP_PRESETS)) {
      const extra = preset.id === "cold_question" ? COLD_START_EXTRA_BANNED : []
      for (const line of preset.lines) {
        expect(Array.from(line).length).toBeLessThanOrEqual(18)
        expect(sanitizeLiveReply(line, extra)).toEqual({
          blocked: false,
          rewritten: false,
          text: line.trim(),
        })
      }
    }
    for (const [stageKey, chips] of Object.entries(QUICK_MANUAL_CHIPS)) {
      const extra = stageKey === "cold_start" ? COLD_START_EXTRA_BANNED : []
      for (const chip of chips) {
        expect(sanitizeLiveReply(chip, extra)).toEqual({
          blocked: false,
          rewritten: false,
          text: chip.trim(),
        })
      }
    }
    for (const line of WELCOME_PRESETS.minimal.lines) {
      expect(Array.from(line).length).toBeLessThanOrEqual(14)
    }
  })

  it("覆盖键盘连平板、播多久、怎么变现、啥软件全场景问答，引导去抖音群且连续同话题自动防连重轮换", () => {
    const joinedWarmup = WARMUP_PRESETS.real_short.lines.join("\n")
    expect(joinedWarmup).toContain("怎么连接在一起的？键盘和平板")
    expect(joinedWarmup).toContain("主播播多久")
    expect(joinedWarmup).toContain("怎么变现")
    expect(joinedWarmup).toContain("啥软件")
    expect(joinedWarmup).toContain("抖音群")

    let now = 200_000
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "mom",
      previewOnly: false,
      now: () => now,
      rng: () => 0,
    })

    // 1. 问键盘和平板怎么连接 -> 命中 device_connect，且第二次同组提问自动换另一句回复
    const c1 = engine.decide({ type: "chat", user: "小陈", text: "怎么连接在一起的？键盘和平板", ts: now })
    expect(c1.action).toBe("send")
    if (c1.action === "send") {
      expect(c1.source).toBe("keyword:device_connect")
      expect(c1.text).toMatch(/抖音.*群/)
    }

    now += 15_000
    const c2 = engine.decide({ type: "chat", user: "小林", text: "平板和蓝牙键盘怎么连的呀", ts: now })
    expect(c2.action).toBe("send")
    if (c1.action === "send" && c2.action === "send") {
      expect(c2.source).toBe("keyword:device_connect")
      expect(c2.text.replace(/^@\S+\s+/, "")).not.toBe(c1.text.replace(/^@\S+\s+/, ""))
    }

    // 2. 问主播播多久了 -> 命中 streamer_tenure 并引导抖音群
    now += 15_000
    const t1 = engine.decide({ type: "chat", user: "阿梅", text: "主播播多久了呀", ts: now })
    expect(t1.action).toBe("send")
    if (t1.action === "send") {
      expect(t1.source).toBe("keyword:streamer_tenure")
      expect(t1.text).toMatch(/抖音.*群/)
    }

    // 3. 问主播怎么变现的 -> 命中 monetize_coop 并合规引导进抖音群
    now += 15_000
    const m1 = engine.decide({ type: "chat", user: "宝妈琪琪", text: "主播怎么变现的呀？普通人能跟着做同款吗", ts: now })
    expect(m1.action).toBe("send")
    if (m1.action === "send") {
      expect(m1.source).toBe("keyword:monetize_coop")
      expect(m1.text).toMatch(/抖音.*群/)
    }

    // 4. 问啥软件 -> 命中 tool_entry 并多样化引导进抖音群
    now += 15_000
    const s1 = engine.decide({ type: "chat", user: "老周", text: "主播这是啥软件", ts: now })
    expect(s1.action).toBe("send")
    if (s1.action === "send") {
      expect(s1.source).toBe("keyword:tool_entry")
      expect(s1.text).toMatch(/抖音.*群/)
    }
  })
})
