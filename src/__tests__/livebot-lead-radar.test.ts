import { describe, it, expect } from "vitest"
import { LivebotEngine } from "@/lib/livebot/engine"
import {
  createRadarSession,
  ingestEventToRadar,
  getRankedLeads,
  buildIcebreakerDm,
  buildSessionSummaryText,
  type RadarSession,
} from "@/lib/livebot/lead-radar"

describe("lead-radar 高意向潜客雷达", () => {
  it("路过单次进场不入榜，问软件/学段/价格直接归为 A 类强意向置顶，忽略 self/fatal", () => {
    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(session, { type: "self", user: "我方助播", text: "欢迎大家", ts: t0 })
    ingestEventToRadar(session, { type: "fatal", user: "系统", ts: t0 })
    ingestEventToRadar(session, { type: "enter", user: "路人甲", ts: t0 })
    ingestEventToRadar(session, {
      type: "chat",
      user: "宝妈小美",
      text: "初二课本同步怎么练？多少钱",
      ts: t0 + 1000,
    })

    expect(session.totalEvents).toBe(2)

    const leads = getRankedLeads(session)
    expect(leads).toHaveLength(1)
    expect(leads[0].user).toBe("宝妈小美")
    expect(leads[0].tier).toBe("A")
    expect(leads[0].tags).toContain("问学段:初二")
    expect(leads[0].tags).toContain("问费用")
    expect(leads[0].tags).toContain("问入口")
  })

  it("进场后停留跨度满 3 分钟再次互动，自动识别为 B 类『停留超3分钟』潜客", () => {
    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(session, { type: "enter", user: "陈姐", ts: t0 })
    ingestEventToRadar(session, { type: "like", user: "陈姐", ts: t0 + 185_000 })

    const leads = getRankedLeads(session)
    expect(leads).toHaveLength(1)
    expect(leads[0]).toMatchObject({ user: "陈姐", tier: "B", score: 30 })
    expect(leads[0].tags).toContain("停留超3分钟")
  })

  it("按观众具体标签生成针对性的二次转化破冰私信与复盘清单", () => {
    const emptySession = createRadarSession("8848", 1_700_000_000_000)
    expect(buildSessionSummaryText(emptySession, 1_700_000_600_000)).toContain("暂无达到阈值的潜客")

    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(session, {
      type: "chat",
      user: "王妈妈",
      text: "新概念一能练吗？",
      ts: t0,
    })
    ingestEventToRadar(session, {
      type: "chat",
      user: "李哥",
      text: "平板怎么进",
      ts: t0 + 1000,
    })
    ingestEventToRadar(session, {
      type: "gift",
      user: "张姐",
      gift: { name: "小心心", count: 1 },
      ts: t0 + 2000,
    })

    const leads = getRankedLeads(session)
    const wangLead = leads.find((l) => l.user === "王妈妈")!
    const liLead = leads.find((l) => l.user === "李哥")!
    const zhangLead = leads.find((l) => l.user === "张姐")!

    const dmGrade = buildIcebreakerDm(wangLead)
    expect(dmGrade).toContain("新概念")
    expect(dmGrade).toContain("边学英语边做点分享")

    const dmEntry = buildIcebreakerDm(liLead)
    expect(dmEntry).toContain("连词成句练英语")
    expect(dmEntry).toContain("做点分享")

    const dmStay = buildIcebreakerDm(zhangLead)
    expect(dmStay).toContain("互动支持")
    expect(dmStay).toContain("边学习边做点分享")

    const summary = buildSessionSummaryText(session, t0 + 30 * 60_000)
    expect(summary).toContain("房间号：8848 · 时长：约 30 分钟")
    expect(summary).toContain("王妈妈")
    expect(summary).toContain("新概念一能练吗")

    // 问变现/合作与问设备连接同样入榜并生成针对性抖音粉丝群引导私信
    ingestEventToRadar(session, {
      type: "chat",
      user: "副业宝妈",
      text: "主播怎么变现的呀？想跟着播同款",
      ts: t0 + 3000,
    })
    ingestEventToRadar(session, {
      type: "chat",
      user: "数码学友",
      text: "怎么连接在一起的？蓝牙键盘和手机",
      ts: t0 + 4000,
    })
    const monetizeLead = session.viewers["副业宝妈"]!
    expect(monetizeLead.tags).toContain("问变现/合作")
    expect(monetizeLead.tier).toBe("A")
    expect(buildIcebreakerDm(monetizeLead)).toContain("抖音粉丝群")

    const deviceLead = session.viewers["数码学友"]!
    expect(deviceLead.tags).toContain("问设备连接")
    expect(buildIcebreakerDm(deviceLead)).toContain("蓝牙")
  })

  it("英文缩写词边界保护：market/carpet 不误触 KET/PET，真实 KET/PET 正常识别", () => {
    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(session, {
      type: "chat",
      user: "练习生A",
      text: "supermarket and market",
      ts: t0,
    })
    ingestEventToRadar(session, {
      type: "chat",
      user: "练习生B",
      text: "clean the carpet on the floor",
      ts: t0 + 1000,
    })
    ingestEventToRadar(session, {
      type: "chat",
      user: "备考妈咪",
      text: "孩子备考KET能练吗",
      ts: t0 + 2000,
    })
    ingestEventToRadar(session, {
      type: "chat",
      user: "剑桥爸爸",
      text: "考 pet 适合用吗",
      ts: t0 + 3000,
    })

    expect(session.viewers["练习生A"].matchedGrade).toBeUndefined()
    expect(session.viewers["练习生A"].tags.some((t) => t.startsWith("问学段:"))).toBe(false)
    expect(session.viewers["练习生A"].tier).toBe("none")

    expect(session.viewers["练习生B"].matchedGrade).toBeUndefined()
    expect(session.viewers["练习生B"].tags.some((t) => t.startsWith("问学段:"))).toBe(false)
    expect(session.viewers["练习生B"].tier).toBe("none")

    expect(session.viewers["备考妈咪"].matchedGrade).toBe("KET")
    expect(session.viewers["备考妈咪"].tags).toContain("问学段:KET")
    expect(session.viewers["备考妈咪"].tier).toBe("A")

    expect(session.viewers["剑桥爸爸"].matchedGrade).toBe("PET")
    expect(session.viewers["剑桥爸爸"].tags).toContain("问学段:PET")
    expect(session.viewers["剑桥爸爸"].tier).toBe("A")
  })

  it("同一观众多次提及不同学段（如『初二』后再问『新概念』），保留清晰标签但学段加分仅计一次(+40)", () => {
    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(session, {
      type: "chat",
      user: "双孩宝妈",
      text: "初二",
      ts: t0,
    })
    expect(session.viewers["双孩宝妈"].score).toBe(40)

    ingestEventToRadar(session, {
      type: "chat",
      user: "双孩宝妈",
      text: "新概念",
      ts: t0 + 5000,
    })

    const v = session.viewers["双孩宝妈"]
    expect(v.tags).toContain("问学段:初二")
    expect(v.tags).toContain("问学段:新概念")
    expect(v.tags).toContain("多次互动")
    // 学段 +40（仅一次） + 多次互动 +20 = 60，不会重复叠加到 100
    expect(v.score).toBe(60)
  })

  it("React 浅拷贝快照安全性：更新已有观众时克隆 ViewerLead 及内部数组，不污染旧快照", () => {
    const snap1 = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(snap1, {
      type: "chat",
      user: "宝妈小美",
      text: "初二能学吗",
      ts: t0,
    })

    const prevViewerRef = snap1.viewers["宝妈小美"]
    const prevTagsSnapshot = [...prevViewerRef.tags]
    const prevQuotesSnapshot = [...prevViewerRef.sampleQuotes]

    // 模拟 LivebotConsole 中的 React 状态浅拷贝更新
    const snap2: RadarSession = { ...snap1, viewers: { ...snap1.viewers } }
    ingestEventToRadar(snap2, {
      type: "chat",
      user: "宝妈小美",
      text: "多少钱开通会员",
      ts: t0 + 3000,
    })

    expect(snap2.viewers["宝妈小美"]).not.toBe(prevViewerRef)
    expect(snap1.viewers["宝妈小美"].tags).toEqual(prevTagsSnapshot)
    expect(snap1.viewers["宝妈小美"].sampleQuotes).toEqual(prevQuotesSnapshot)
    expect(snap2.viewers["宝妈小美"].tags).toContain("问费用")
    expect(snap2.viewers["宝妈小美"].sampleQuotes).toHaveLength(2)
  })

  it("followedUp 排序规则：未跟进潜客始终排在已跟进之前，同状态按分数降序、最近活跃时间降序", () => {
    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    // 高分 A 类（问入口+问费用 = 100），但标记为已跟进
    ingestEventToRadar(session, {
      type: "chat",
      user: "高分已跟进",
      text: "什么软件多少钱",
      ts: t0 + 5000,
    })
    session.viewers["高分已跟进"] = {
      ...session.viewers["高分已跟进"],
      followedUp: true,
    }

    // B 类潜客 1（较早送礼 = 30）
    ingestEventToRadar(session, {
      type: "gift",
      user: "B类较早",
      gift: { name: "小心心", count: 1 },
      ts: t0 + 1000,
    })

    // B 类潜客 2（较晚送礼 = 30）
    ingestEventToRadar(session, {
      type: "gift",
      user: "B类较晚",
      gift: { name: "小心心", count: 1 },
      ts: t0 + 3000,
    })

    // A 类未跟进（问学段 = 40）
    ingestEventToRadar(session, {
      type: "chat",
      user: "A类未跟进",
      text: "三年级同步",
      ts: t0 + 2000,
    })

    const ranked = getRankedLeads(session)
    expect(ranked.map((l) => l.user)).toEqual([
      "A类未跟进",
      "B类较晚",
      "B类较早",
      "高分已跟进",
    ])
  })

  it("单场超过 200 人上限时自动淘汰无意向路人（tier=none），保留全部 A/B 类潜客", () => {
    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(session, {
      type: "chat",
      user: "核心潜客A",
      text: "什么软件多少钱",
      ts: t0,
    })
    ingestEventToRadar(session, {
      type: "gift",
      user: "核心潜客B",
      gift: { name: "鲜花", count: 1 },
      ts: t0 + 100,
    })

    for (let i = 1; i <= 205; i++) {
      ingestEventToRadar(session, {
        type: "enter",
        user: `路人_${i}`,
        ts: t0 + 1000 + i,
      })
    }

    expect(Object.keys(session.viewers)).toHaveLength(200)
    expect(session.viewers["核心潜客A"]).toBeDefined()
    expect(session.viewers["核心潜客B"]).toBeDefined()
    expect(getRankedLeads(session).map((l) => l.user)).toEqual(["核心潜客A", "核心潜客B"])
  })

  it("全员均为 A/B 类潜客且超过 200 人时，兜底优先淘汰已跟进/低分/最早活跃条目，严格守住 200 上限", () => {
    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(session, {
      type: "chat",
      user: "已跟进潜客",
      text: "多少钱",
      ts: t0 + 9999,
    })
    session.viewers = {
      ...session.viewers,
      已跟进潜客: { ...session.viewers["已跟进潜客"], followedUp: true },
    }

    for (let i = 1; i <= 200; i++) {
      ingestEventToRadar(session, {
        type: "gift",
        user: `未跟进送礼_${i}`,
        gift: { name: "小心心", count: 0 },
        ts: t0 + i,
      })
    }

    expect(Object.keys(session.viewers)).toHaveLength(200)
    expect(session.viewers["已跟进潜客"]).toBeUndefined()
    expect(session.viewers["未跟进送礼_1"].giftCount).toBe(1)

    // 再新增 1 名未跟进高分 A 类潜客，应淘汰未跟进中分数最低且最早的 未跟进送礼_1
    ingestEventToRadar(session, {
      type: "chat",
      user: "新增高分A类",
      text: "iPad能用人教版四级吗",
      ts: t0 + 50_000,
    })

    expect(Object.keys(session.viewers)).toHaveLength(200)
    expect(session.viewers["未跟进送礼_1"]).toBeUndefined()
    expect(session.viewers["新增高分A类"].tags).toContain("问入口")
    expect(session.viewers["新增高分A类"].tags).toContain("问学段:人教版")
  })

  it("助播老号自回显与忽略名单过滤：LivebotEngine.isSelfEcho 公开可查，命中自回显后移出榜单并忽略后续事件", () => {
    let now = 1_700_000_000_000
    const engine = new LivebotEngine({
      stage: "traffic_convert",
      persona: "mom",
      previewOnly: false,
      now: () => now,
    })

    const replyText = "@王姐 点开左上角主播头像进粉丝群看学习资料啦😊"
    engine.recordSentText(replyText, now)
    expect(engine.isSelfEcho(replyText)).toBe(true)
    expect(engine.isSelfEcho("完全无关的观众发言")).toBe(false)

    const session = createRadarSession("8848", now)
    const prevViewersRef = session.viewers

    // 助播老号先进场（此时尚未知晓其为助播号）
    ingestEventToRadar(session, { type: "enter", user: "助播小号", ts: now })
    expect(session.viewers).not.toBe(prevViewersRef)
    expect(session.viewers["助播小号"]).toBeDefined()
    expect(session.totalEvents).toBe(1)

    // 助播老号发出自动回复，回显被 DOM 抓回（含教材/费用关键词也不应入榜，且必须清理已有记录）
    now += 1000
    const echoText = "小学到高中同步教材都有，会员怎么买看粉丝群资料"
    engine.recordSentText(echoText, now)
    ingestEventToRadar(
      session,
      { type: "chat", user: "助播小号", text: echoText, ts: now },
      {
        isSelfEcho: (text, ts) => engine.isSelfEcho(text, ts),
        ignoreUsers: ["黑名单水军"],
      },
    )

    expect(session.viewers["助播小号"]).toBeUndefined()
    expect(session.selfUsers).toContain("助播小号")
    expect(session.totalEvents).toBe(1)

    // 后续助播老号再次发弹幕或点赞，直接被 selfUsers 拦截
    now += 200_000
    ingestEventToRadar(session, {
      type: "chat",
      user: "助播小号",
      text: "初二多少钱什么软件",
      ts: now,
    })
    expect(session.viewers["助播小号"]).toBeUndefined()
    expect(getRankedLeads(session)).toHaveLength(0)

    // ignoreUsers 名单同样直接拦截
    ingestEventToRadar(
      session,
      { type: "chat", user: "黑名单水军", text: "多少钱什么软件", ts: now },
      { ignoreUsers: ["黑名单水军"] },
    )
    expect(session.viewers["黑名单水军"]).toBeUndefined()
  })

  it("空白弹幕不累加 chatCount，超长多行语录折叠空白并按 70 码点单行截断", () => {
    const session = createRadarSession("8848", 1_700_000_000_000)
    const t0 = 1_700_000_000_000

    ingestEventToRadar(session, { type: "chat", user: "空白用户", text: "   \n\t  ", ts: t0 })
    ingestEventToRadar(session, { type: "chat", user: "空白用户", text: "\n  ", ts: t0 + 1000 })

    expect(session.viewers["空白用户"].chatCount).toBe(0)
    expect(session.viewers["空白用户"].tags).not.toContain("多次互动")
    expect(session.viewers["空白用户"].sampleQuotes).toEqual([])

    const longMultiline = `苹果能用外研版六级吗？\n\t${"孩子记单词特别慢想同步练句子".repeat(6)}`
    ingestEventToRadar(session, {
      type: "chat",
      user: "长文家长",
      text: longMultiline,
      ts: t0 + 2000,
    })

    const quote = session.viewers["长文家长"].sampleQuotes[0]
    expect(quote).not.toContain("\n")
    expect(quote).not.toContain("\t")
    expect(quote.endsWith("…")).toBe(true)
    expect(Array.from(quote)).toHaveLength(71) // 70 个字符 + 末尾省略号 `…`
  })
})
