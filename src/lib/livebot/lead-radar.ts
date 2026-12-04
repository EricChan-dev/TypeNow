import type { IncomingLiveEvent } from "./engine"

export interface ViewerLead {
  user: string
  firstSeenAt: number
  lastSeenAt: number
  chatCount: number
  giftCount: number
  tags: string[]
  matchedGrade?: string
  sampleQuotes: string[]
  score: number
  tier: "A" | "B" | "none"
  followedUp: boolean
}

export interface RadarSession {
  id: string
  roomId: string
  startedAt: number
  totalEvents: number
  viewers: Record<string, ViewerLead>
  selfUsers?: string[]
}

export interface RadarIngestOptions {
  isSelfEcho?: (text: string | undefined, ts: number) => boolean
  ignoreUsers?: readonly string[]
}

const ENTRY_RE =
  /什么软件|哪款软件|啥软件|什么工具|啥工具|叫什么|怎么练|在哪练|在哪学|在哪用|怎么进|怎么领|入口|平板|\bipad|电脑|手机能用|苹果能用/i
const DEVICE_RE =
  /怎么连|连接|连在?一起|蓝牙键盘|有线键盘|转换头|转接头|拓展坞|\botg\b|什么键盘|啥键盘|键盘哪[里儿]?买|同款键盘/i
const MONETIZE_RE =
  /变现|赚米|挣米|赚钱|挣钱|搞钱|有收益|什么收益|怎么赚|靠什么赚|副业|做同款|播同款|同款直播|怎么带货|能跟着做|跟着播|宝妈能做|普通人能做|怎么合作|合伙人|代理|加盟|授权/
const PRICE_RE = /多少钱|收费|免费|怎么买|会员|价格|贵不贵|开通/
const GRADE_EXTRACT_RE =
  /(小学|初中|高中|三年级|四年级|五年级|六年级|初一|初二|初三|高一|高二|高三|中考|高考|新概念|人教版|外研版|自然拼读|音标|零基础|\bKET\b|\bPET\b|四级|六级)/i
const PAIN_QUESTION_RE = /记不住|背了就忘|语法|造句|哑巴英语|[?？]|吗|怎么|如何/

export function createRadarSession(roomId: string, now = Date.now()): RadarSession {
  return {
    id: `sess_${now}`,
    roomId,
    startedAt: now,
    totalEvents: 0,
    viewers: {},
    selfUsers: [],
  }
}

function recomputeScore(v: ViewerLead): void {
  let score = 0
  if (v.tags.includes("问变现/合作")) score += 60
  if (v.tags.includes("问入口")) score += 50
  if (v.tags.includes("问费用")) score += 50
  if (v.matchedGrade) score += 40
  if (v.tags.includes("问设备连接")) score += 35
  if (v.tags.includes("痛点提问")) score += 25
  if (v.giftCount > 0) score += 30
  if (v.lastSeenAt - v.firstSeenAt >= 180_000) {
    if (!v.tags.includes("停留超3分钟")) v.tags.push("停留超3分钟")
    score += 30
  }
  if (v.chatCount >= 2) {
    if (!v.tags.includes("多次互动")) v.tags.push("多次互动")
    score += 20
  }
  v.score = score
  v.tier = score >= 40 ? "A" : score >= 20 ? "B" : "none"
}

export function ingestEventToRadar(
  session: RadarSession,
  ev: IncomingLiveEvent,
  opts?: RadarIngestOptions,
): void {
  if (ev.type === "self" || ev.type === "fatal") return
  const user = String(ev.user ?? "").trim().slice(0, 40)
  if (!user) return
  if (opts?.ignoreUsers?.includes(user) || session.selfUsers?.includes(user)) return

  const ts = ev.ts || Date.now()
  if (ev.type === "chat" && opts?.isSelfEcho?.(ev.text, ts)) {
    session.selfUsers = [...(session.selfUsers ?? []), user]
    if (user in session.viewers) {
      const cleaned = { ...session.viewers }
      delete cleaned[user]
      session.viewers = cleaned
    }
    return
  }

  session.totalEvents += 1
  const viewers = { ...session.viewers }
  const existing = viewers[user]
  const viewer: ViewerLead = existing
    ? {
        ...existing,
        firstSeenAt: Math.min(existing.firstSeenAt, ts),
        lastSeenAt: Math.max(existing.lastSeenAt, ts),
        tags: [...existing.tags],
        sampleQuotes: [...existing.sampleQuotes],
      }
    : {
        user,
        firstSeenAt: ts,
        lastSeenAt: ts,
        chatCount: 0,
        giftCount: 0,
        tags: [],
        sampleQuotes: [],
        score: 0,
        tier: "none",
        followedUp: false,
      }
  viewers[user] = viewer

  if (ev.type === "gift") {
    const rawCount = Number(ev.gift?.count)
    viewer.giftCount += Number.isFinite(rawCount) ? Math.max(1, rawCount || 1) : 1
    if (!viewer.tags.includes("送礼支持")) viewer.tags.push("送礼支持")
  }

  if (ev.type === "chat" && ev.text != null) {
    const text = String(ev.text).replace(/\s+/g, " ").trim()
    if (text) {
      viewer.chatCount += 1
      const chars = Array.from(text)
      const quote = chars.length > 70 ? `${chars.slice(0, 70).join("")}…` : text
      if (viewer.sampleQuotes.length < 3 && !viewer.sampleQuotes.includes(quote)) {
        viewer.sampleQuotes.push(quote)
      }
      if (MONETIZE_RE.test(text) && !viewer.tags.includes("问变现/合作")) viewer.tags.push("问变现/合作")
      if (DEVICE_RE.test(text) && !viewer.tags.includes("问设备连接")) viewer.tags.push("问设备连接")
      if (ENTRY_RE.test(text) && !viewer.tags.includes("问入口")) viewer.tags.push("问入口")
      if (PRICE_RE.test(text) && !viewer.tags.includes("问费用")) viewer.tags.push("问费用")
      const gradeMatch = text.match(GRADE_EXTRACT_RE)
      if (gradeMatch) {
        const grade = /^(ket|pet)$/i.test(gradeMatch[1]) ? gradeMatch[1].toUpperCase() : gradeMatch[1]
        viewer.matchedGrade = grade
        const gradeTag = `问学段:${grade}`
        if (!viewer.tags.includes(gradeTag)) viewer.tags.push(gradeTag)
      }
      if (PAIN_QUESTION_RE.test(text) && !viewer.tags.includes("痛点提问")) {
        viewer.tags.push("痛点提问")
      }
    }
  }

  recomputeScore(viewer)

  // 单场人数超过 200 时先清理无意向路人；全为 A/B 潜客时淘汰已跟进/最低分/最早活跃条目，严格守住 200 上限
  const allViewers = Object.values(viewers)
  if (allViewers.length > 200) {
    let excess = allViewers.length - 200
    const noneCandidates = allViewers
      .filter((v) => v.tier === "none")
      .sort((a, b) => a.score - b.score || a.lastSeenAt - b.lastSeenAt)
    for (const c of noneCandidates) {
      if (excess <= 0) break
      delete viewers[c.user]
      excess -= 1
    }
    if (excess > 0) {
      const abCandidates = Object.values(viewers).sort((a, b) => {
        if (a.followedUp !== b.followedUp) return a.followedUp ? -1 : 1
        if (a.score !== b.score) return a.score - b.score
        return a.lastSeenAt - b.lastSeenAt
      })
      for (let i = 0; i < Math.min(excess, abCandidates.length); i++) {
        delete viewers[abCandidates[i].user]
      }
    }
  }

  session.viewers = viewers
}

export function getRankedLeads(session: RadarSession): ViewerLead[] {
  return Object.values(session.viewers)
    .filter((v) => v.tier === "A" || v.tier === "B")
    .sort((a, b) => {
      if (a.followedUp !== b.followedUp) return a.followedUp ? 1 : -1
      if (b.score !== a.score) return b.score - a.score
      return b.lastSeenAt - a.lastSeenAt
    })
}

// 对齐运营手册第 08 节二次转化破冰话术
export function buildIcebreakerDm(lead: ViewerLead): string {
  if (lead.tags.includes("问变现/合作")) {
    return `亲，你好～刚在直播间看到你有问咱们不露脸敲英语直播怎么变现/做同款的事，公屏有些细节不方便展开讲～咱们平时就是平板连蓝牙键盘边练英语边分享同款工具，普通人和宝妈在家都能起步。你这边是想了解自己开播做同款，还是先体验下练习工具呀？进咱们抖音粉丝群也可以直接看完整说明哦！`
  }
  if (lead.matchedGrade) {
    return `亲，你好～刚在直播间看到你有问【${lead.matchedGrade}】英语同步练习的事，直播时消息滚得快怕没给你讲透～目前主要是记单词吃力，还是连词写句子容易卡壳呀？另外想顺便问下，你这边是想纯学习提升，还是想边学英语边做点分享呢？`
  }
  if (lead.tags.includes("问设备连接")) {
    return `亲，你好～刚在直播间看到你有问平板和键盘怎么连接打字的事！其实平板或手机开蓝牙直接配对（或者插个几块钱的小转接头）就能连上跟着敲句子啦，同款设备清单和练习入口我都放在咱们抖音粉丝群公告里了～你是准备给自己练，还是给家里孩子配一套呀？`
  }
  if (lead.tags.includes("问入口") || lead.tags.includes("问费用")) {
    return `亲，你好～刚在直播间看到你有关注咱们连词成句练英语的方法！想了解下你是自己充电提升、带家里孩子同步练课本，还是也想了解一边学英语一边做点分享呀？`
  }
  return `亲，你好～看到你刚在直播间陪我待了好一会儿还互动支持，特别感谢！想问问你这边主要是想纯学习英语/辅导孩子呢，还是想边学习边做点分享呀？`
}

export function buildSessionSummaryText(session: RadarSession, now = Date.now()): string {
  const mins = Math.max(1, Math.round((now - session.startedAt) / 60_000))
  const leads = getRankedLeads(session)
  const lines = [
    `【喵学未来直播复盘与潜客跟进单】`,
    `房间号：${session.roomId || "未填"} · 时长：约 ${mins} 分钟 · 累计互动事件：${session.totalEvents}`,
    `筛选出高意向/长停留潜客：${leads.length} 人`,
    `--------------------------------`,
  ]
  if (leads.length === 0) {
    lines.push("本场暂无达到阈值的潜客，继续保持固定时段开播积累标签！")
  } else {
    leads.forEach((l, idx) => {
      const icon = l.tier === "A" ? "🔥强意向" : "⭐高粘性"
      const quote = l.sampleQuotes.length ? `｜原话：「${l.sampleQuotes.join(" / ")}」` : ""
      lines.push(`${idx + 1}. [${icon}] ${l.user}（${l.tags.join("、")}）${quote}`)
    })
  }
  return lines.join("\n")
}
