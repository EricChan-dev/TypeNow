import {
  ALLOWED_EVENTS,
  EVENT_CATEGORY_LABELS,
  EVENT_META,
  type AnalyticsEvent,
  type EventCategory,
} from "@/lib/analytics-events"

export const EVENT_CATEGORY_COLORS: Record<EventCategory | "other", string> = {
  traffic: "cyan",
  account: "geekblue",
  learning: "purple",
  payment: "gold",
  other: "default",
}

const ALLOWED_SET = new Set<string>(ALLOWED_EVENTS)

export function getEventCategory(eventType: string): EventCategory | "other" {
  return ALLOWED_SET.has(eventType) ? EVENT_META[eventType as AnalyticsEvent].category : "other"
}

export function getEventCategoryLabel(eventType: string): string {
  const cat = getEventCategory(eventType)
  return cat === "other" ? "其他" : EVENT_CATEGORY_LABELS[cat]
}

export function getEventDescription(eventType: string): string | null {
  return ALLOWED_SET.has(eventType) ? EVENT_META[eventType as AnalyticsEvent].description : null
}

/** 将时间转换为直观的中文相对时间，如「3 小时前」「2 天前」。 */
export function formatRelativeTime(
  value: string | Date | null | undefined,
  nowMs = Date.now(),
): string {
  if (!value) return "—"
  const d = value instanceof Date ? value : new Date(value)
  const ts = d.getTime()
  if (!Number.isFinite(ts)) return "—"
  const diffSec = Math.round((nowMs - ts) / 1000)
  if (diffSec < 0) return "刚刚"
  if (diffSec < 60) return "刚刚"
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour} 小时前`
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 30) return `${diffDay} 天前`
  const diffMonth = Math.floor(diffDay / 30)
  if (diffMonth < 12) return `${diffMonth} 个月前`
  const diffYear = Math.floor(diffMonth / 12)
  return `${diffYear} 年前`
}

/** 毫秒时长 → 易读中文（如 45秒、2分18秒）。 */
export function formatDurationMs(ms: unknown): string | null {
  const n = typeof ms === "number" ? ms : Number(ms)
  if (!Number.isFinite(n) || n < 0) return null
  if (n < 1000) return `${Math.round(n)}ms`
  const totalSec = Math.round(n / 1000)
  if (totalSec < 60) return `${totalSec}秒`
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  if (min < 60) return sec > 0 ? `${min}分${sec}秒` : `${min}分钟`
  const hr = Math.floor(min / 60)
  const remMin = min % 60
  return remMin > 0 ? `${hr}小时${remMin}分` : `${hr}小时`
}

const MODE_LABELS: Record<string, string> = {
  dictation: "听写",
  puzzle: "拼图",
  learning: "学习",
  speaking: "口语",
  shadowing: "跟读",
  watch: "观看",
  c2e: "中译英",
  fingering: "指法",
}

const PLAN_LABELS: Record<string, string> = {
  monthly: "月卡会员",
  quarterly: "季卡会员",
  yearly: "年卡会员",
  partner: "合伙人版",
  trial: "体验会员",
}

const METHOD_LABELS: Record<string, string> = {
  wechat: "微信",
  phone: "手机号",
  sms: "短信验证码",
  password: "密码",
  close: "右上角关闭",
  dismiss: "暂不领取",
  backdrop: "点击遮罩",
}

const CTA_LABELS: Record<string, string> = {
  landing_nav_login: "顶栏「登录」",
  landing_nav_cta: "顶栏「免费开始」",
  landing_hero_cta: "首屏「免费开始学习」",
  landing_footer_cta: "底部行动按钮",
  landing_course_card: "热门课程卡片",
}

const PROP_KEY_LABELS: Record<string, string> = {
  courseId: "课程",
  courseTitle: "课程名",
  lessonId: "课时",
  lessonTitle: "课时名",
  mode: "模式",
  progress: "进度",
  total: "总句数",
  index: "当前句",
  completed: "是否完成",
  durationMs: "耗时",
  score: "得分",
  sentences_count: "句序",
  sentences: "句数",
  scene: "场景",
  method: "方式",
  channel: "渠道",
  source: "来源",
  from: "来源页",
  from_page: "来源页",
  referrer: "来源",
  element: "元素",
  cta: "按钮",
  target: "目标页",
  authed: "已登录",
  plan: "套餐",
  amount: "金额",
  days: "天数",
  reason: "原因",
  surface: "展示位",
  device: "设备",
  ok: "成功",
  cached: "命中缓存",
  cacheHit: "命中缓存",
  hasData: "有预生成数据",
  hasChunks: "有分块数据",
  hasImage: "有词图",
  hasZh: "有中文释义",
  action: "操作",
  scope: "范围",
  changed: "修改数",
  edits: "编辑次数",
  llmCalls: "模型调用",
  submitted: "已提交",
  referred: "有邀请人",
  isNewUser: "新用户",
  kind: "类型",
  expiresIn: "有效期(秒)",
}

export interface FormattedPage {
  label: string
  path: string | null
  raw: string | null
}

/** 把原始 pageUrl 转成一眼看懂的中文页面名 + 精简路径。 */
export function formatEventPage(pageUrl: string | null | undefined): FormattedPage {
  if (!pageUrl) return { label: "未记录页面", path: null, raw: null }
  let pathname = pageUrl
  let searchParams: URLSearchParams | null = null
  try {
    const u = pageUrl.startsWith("http")
      ? new URL(pageUrl)
      : new URL(pageUrl, "https://local.invalid")
    pathname = u.pathname
    searchParams = u.searchParams
  } catch {
    pathname = pageUrl.split("?")[0] ?? pageUrl
  }

  const mode = searchParams?.get("mode")
  const modeSuffix = mode && MODE_LABELS[mode] ? `（${MODE_LABELS[mode]}）` : ""

  let label = pathname
  if (pathname === "/" || pathname === "/classic") label = "官网落地页"
  else if (pathname === "/login") label = "登录页"
  else if (pathname === "/bind-phone") label = "绑定手机号页"
  else if (pathname === "/pricing") label = "定价页"
  else if (pathname === "/home") label = "学习首页"
  else if (pathname === "/home/store") label = "课程广场"
  else if (pathname.startsWith("/home/store/checkout")) label = "课程收银台"
  else if (pathname.startsWith("/home/store/")) label = "商城课程详情"
  else if (pathname === "/home/courses") label = "我的课程"
  else if (pathname.startsWith("/home/courses/")) label = "课程详情页"
  else if (pathname.startsWith("/home/learn/")) label = `句子练习页${modeSuffix}`
  else if (pathname === "/home/animation") label = "视频跟练列表"
  else if (pathname.startsWith("/home/animation/")) label = `视频跟练页${modeSuffix}`
  else if (pathname === "/home/review/session") label = "错题复习练习"
  else if (pathname === "/home/review") label = "错题本"
  else if (pathname === "/home/dictionary") label = "查词 / 单词本"
  else if (pathname === "/home/phonetics") label = "趣学音标"
  else if (pathname.startsWith("/home/ai-talk")) label = "AI 口语对话"
  else if (pathname === "/home/membership") label = "会员中心"
  else if (pathname === "/home/checkout") label = "会员收银台"
  else if (pathname.startsWith("/home/partner")) label = "推广中心"
  else if (pathname.startsWith("/home/studio")) label = "课程孵化间"
  else if (pathname.startsWith("/home/knowledge")) label = "知识库"
  else if (pathname === "/home/settings") label = "个人设置"
  else if (pathname === "/home/leaderboard") label = "排行榜"
  else if (pathname === "/home/notes") label = "学习笔记"

  const shortPath = pathname.length > 36 ? `${pathname.slice(0, 34)}…` : pathname
  return { label, path: shortPath, raw: pageUrl }
}

export interface EventPropTag {
  label: string
  color?: string
}

export interface FormattedEventProps {
  summary: string
  tags: EventPropTag[]
}

function formatMoney(v: unknown): string {
  const n = Number(v)
  if (!Number.isFinite(n)) return String(v)
  // 订单金额大于 1000 且为整数通常是「分」，否则按元展示
  if (Number.isInteger(n) && n >= 1000) return `¥${(n / 100).toFixed(2)}`
  return `¥${n}`
}

/** 把埋点自由 JSON 属性翻译成可读中文摘要与标签胶囊。 */
export function formatEventProperties(
  eventType: string,
  props: Record<string, unknown> | null | undefined,
): FormattedEventProps {
  if (!props || Object.keys(props).length === 0) {
    return { summary: "无附加属性", tags: [] }
  }

  const tags: EventPropTag[] = []
  const parts: string[] = []

  const mode = typeof props.mode === "string" ? MODE_LABELS[props.mode] ?? props.mode : null
  const dur = props.durationMs != null ? formatDurationMs(props.durationMs) : null

  switch (eventType) {
    case "lesson_exit": {
      if (mode) {
        parts.push(`${mode}模式`)
        tags.push({ label: `${mode}模式`, color: "blue" })
      }
      if (props.progress != null && props.total != null) {
        parts.push(`练到 ${props.progress}/${props.total} 句`)
        tags.push({
          label: `${props.progress}/${props.total} 句`,
          color: props.completed ? "green" : "orange",
        })
      }
      if (props.completed === true) {
        parts.push("已完成本课")
        tags.push({ label: "已完课", color: "green" })
      } else if (props.completed === false) {
        parts.push("中途离开")
        tags.push({ label: "未完课", color: "default" })
      }
      if (dur) {
        parts.push(`用时 ${dur}`)
        tags.push({ label: `耗时 ${dur}` })
      }
      break
    }
    case "practice_complete": {
      if (props.sentences_count != null) {
        parts.push(`本课第 ${props.sentences_count} 句`)
        tags.push({ label: `第 ${props.sentences_count} 句`, color: "purple" })
      }
      if (props.score != null) {
        parts.push(`得分 ${props.score}`)
        tags.push({ label: `得分 ${props.score}`, color: "blue" })
      }
      if (props.scene) {
        const s = MODE_LABELS[String(props.scene)] ?? String(props.scene)
        parts.push(`场景：${s}`)
        tags.push({ label: s })
      }
      break
    }
    case "login_success": {
      const m = props.method ? METHOD_LABELS[String(props.method)] ?? String(props.method) : null
      if (m) {
        parts.push(`${m}登录成功`)
        tags.push({ label: `${m}登录`, color: "green" })
      }
      break
    }
    case "register_success": {
      if (props.channel) {
        parts.push(`渠道：${props.channel}`)
        tags.push({ label: `渠道 ${props.channel}`, color: "geekblue" })
      }
      if (props.referred) {
        parts.push("通过邀请注册")
        tags.push({ label: "有邀请人", color: "gold" })
      }
      if (props.scene || props.qrScene) {
        tags.push({ label: `场景 ${props.scene ?? props.qrScene}` })
      }
      break
    }
    case "cta_click": {
      const cta = props.cta ? CTA_LABELS[String(props.cta)] ?? String(props.cta) : null
      if (cta) {
        parts.push(`点击 ${cta}`)
        tags.push({ label: cta, color: "cyan" })
      }
      if (props.authed === true) tags.push({ label: "已登录态", color: "green" })
      else if (props.authed === false) tags.push({ label: "未登录态" })
      break
    }
    case "paywall_shown": {
      const reasonMap: Record<string, string> = {
        free_time_exhausted: "免费时长已用完",
        trial_available: "可领体验会员",
        pro_required: "需会员解锁",
      }
      const r = props.reason ? reasonMap[String(props.reason)] ?? String(props.reason) : null
      if (r) {
        parts.push(`触发原因：${r}`)
        tags.push({ label: r, color: "orange" })
      }
      break
    }
    case "trial_claimed": {
      if (props.days != null) {
        parts.push(`领取 ${props.days} 天体验会员`)
        tags.push({ label: `${props.days} 天体验`, color: "gold" })
      }
      break
    }
    case "trial_popup_dismissed": {
      const m = props.method ? METHOD_LABELS[String(props.method)] ?? String(props.method) : null
      if (m) {
        parts.push(`关闭方式：${m}`)
        tags.push({ label: m, color: "default" })
      }
      break
    }
    case "click_subscribe":
    case "subscribe_pay_success": {
      if (props.plan) {
        const p = PLAN_LABELS[String(props.plan)] ?? String(props.plan)
        parts.push(`套餐：${p}`)
        tags.push({ label: p, color: "gold" })
      }
      if (props.amount != null) {
        const amt = formatMoney(props.amount)
        parts.push(`金额 ${amt}`)
        tags.push({ label: amt, color: "green" })
      }
      if (props.from_page) {
        tags.push({ label: `来自 ${formatEventPage(String(props.from_page)).label}` })
      }
      break
    }
    case "word_card_opened": {
      tags.push({ label: props.hasImage ? "有词图" : "无词图", color: props.hasImage ? "green" : "default" })
      tags.push({ label: props.hasZh ? "有中文释义" : "无中文释义", color: props.hasZh ? "blue" : "default" })
      parts.push(`词图${props.hasImage ? "有" : "无"} · 释义${props.hasZh ? "有" : "无"}`)
      break
    }
    case "explain_requested": {
      tags.push({ label: props.ok ? "请求成功" : "请求失败", color: props.ok ? "green" : "red" })
      tags.push({ label: props.cached ? "命中缓存" : "实时生成", color: props.cached ? "cyan" : "orange" })
      parts.push(`${props.ok ? "AI 讲解成功" : "AI 讲解失败"}（${props.cached ? "缓存" : "实时生成"}）`)
      break
    }
    case "structure_viewed": {
      const label = props.hasData ? "已有缓存结构" : "实时生成结构"
      parts.push(label)
      tags.push({ label, color: props.hasData ? "green" : "orange" })
      break
    }
    case "fragment_used": {
      const label = props.hasChunks ? "有分块数据" : "退化为整句"
      parts.push(label)
      tags.push({ label, color: props.hasChunks ? "green" : "default" })
      break
    }
    case "touch_notice_shown":
    case "touch_notice_dismissed": {
      if (props.device) {
        parts.push(`设备：${props.device}`)
        tags.push({ label: `设备 ${props.device}` })
      }
      break
    }
    case "studio_created":
    case "studio_repair":
    case "studio_submitted":
    case "studio_review_exit": {
      if (props.action) tags.push({ label: `动作 ${props.action}`, color: "blue" })
      if (props.sentences != null) tags.push({ label: `${props.sentences} 句` })
      if (props.edits != null) tags.push({ label: `编辑 ${props.edits} 次` })
      if (props.changed != null) tags.push({ label: `修改 ${props.changed} 处` })
      if (props.llmCalls != null) tags.push({ label: `LLM ${props.llmCalls} 次`, color: "purple" })
      if (dur) tags.push({ label: `耗时 ${dur}` })
      if (props.submitted === true) tags.push({ label: "已提交审核", color: "green" })
      parts.push(tags.map((t) => t.label).join(" · "))
      break
    }
    default:
      break
  }

  // 兜底把尚未覆盖到的通用关键字段翻译成标签，避免信息丢失
  if (parts.length === 0) {
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === "") continue
      const keyLabel = PROP_KEY_LABELS[k] ?? k
      const valStr =
        typeof v === "boolean"
          ? v
            ? "是"
            : "否"
          : k === "durationMs"
            ? formatDurationMs(v) ?? String(v)
            : typeof v === "object"
              ? JSON.stringify(v)
              : String(v)
      const clipped = valStr.length > 28 ? `${valStr.slice(0, 26)}…` : valStr
      tags.push({ label: `${keyLabel}：${clipped}` })
    }
    return {
      summary: tags.slice(0, 3).map((t) => t.label).join(" · ") || "无附加属性",
      tags: tags.slice(0, 5),
    }
  }

  return {
    summary: parts.join(" · "),
    tags: tags.slice(0, 5),
  }
}

export interface UserStageBadge {
  label: string
  color: string
  hint: string
}

/** 列表/详情一眼辨识用户当前所处的生命周期阶段。 */
export function getUserStageBadge(u: {
  paidOrderCount: number
  isPro: boolean
  practiceCount: number
  eventCount: number
}): UserStageBadge {
  if (u.paidOrderCount > 0) {
    return { label: "已付费", color: "green", hint: `已完成 ${u.paidOrderCount} 笔支付订单` }
  }
  if (u.isPro) {
    return { label: "体验/赠送会员", color: "blue", hint: "当前享有会员权限（无付费订单）" }
  }
  if (u.practiceCount >= 20) {
    return { label: "深度练习", color: "purple", hint: `累计练习 ${u.practiceCount} 句` }
  }
  if (u.practiceCount > 0) {
    return { label: "轻度练习", color: "cyan", hint: `累计练习 ${u.practiceCount} 句` }
  }
  if (u.eventCount > 0) {
    return { label: "仅浏览未练", color: "orange", hint: `有 ${u.eventCount} 条访问埋点，但尚未练习` }
  }
  return { label: "注册未活跃", color: "default", hint: "暂无练习和埋点记录" }
}

export interface JourneyMilestone {
  key: string
  title: string
  done: boolean
  detail: string
}

/** 单用户转化漏斗：一眼看出用户走到了哪一步、卡在哪一步。 */
export function buildUserJourney(input: {
  createdAt?: string | null
  practiceCount: number
  paidOrderCount: number
  revenueFen: number
  trialClaimedAt?: string | null
  eventCounts: Record<string, number>
}): JourneyMilestone[] {
  const c = input.eventCounts
  const courseOpen = c.course_open ?? 0
  const lessonStart = c.lesson_start ?? 0
  const conversionTouch =
    (c.trial_claimed ?? 0) +
    (c.paywall_shown ?? 0) +
    (c.pricing_view ?? 0) +
    (c.click_subscribe ?? 0)

  const practiced = input.practiceCount > 0 || (c.practice_complete ?? 0) > 0
  const openedCourse = courseOpen > 0 || lessonStart > 0 || practiced
  const startedLesson = lessonStart > 0 || practiced
  const touchedConversion = Boolean(input.trialClaimedAt) || conversionTouch > 0 || input.paidOrderCount > 0
  const paid = input.paidOrderCount > 0

  return [
    {
      key: "registered",
      title: "注册建号",
      done: true,
      detail: input.createdAt ? formatRelativeTime(input.createdAt) : "已完成",
    },
    {
      key: "course_open",
      title: "打开课程",
      done: openedCourse,
      detail: courseOpen > 0 ? `${courseOpen} 次` : openedCourse ? "已跳过直达" : "未触发",
    },
    {
      key: "lesson_start",
      title: "进入练习",
      done: startedLesson,
      detail: lessonStart > 0 ? `${lessonStart} 次` : startedLesson ? "已有练习" : "未进入",
    },
    {
      key: "practiced",
      title: "完成练习",
      done: practiced,
      detail: input.practiceCount > 0 ? `${input.practiceCount} 句` : "0 句",
    },
    {
      key: "conversion",
      title: "体验 / 付费意向",
      done: touchedConversion,
      detail: input.trialClaimedAt
        ? "已领体验"
        : conversionTouch > 0
          ? `触达 ${conversionTouch} 次`
          : "未触达",
    },
    {
      key: "paid",
      title: "成功付费",
      done: paid,
      detail: paid ? `${input.paidOrderCount} 单 · ¥${(input.revenueFen / 100).toFixed(2)}` : "未付费",
    },
  ]
}
