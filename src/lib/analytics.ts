"use client"

import {
  VISITOR_COOKIE,
  VISITOR_MAX_AGE_DAYS,
  needsHostOnlyCleanup,
  newVisitorId,
  parseVisitorId,
  visitorCookieDomain,
} from "@/lib/visitor"
import {
  deviceClassOf,
  orientationOf,
  PORTRAIT_MEDIA_QUERY,
  type DeviceClass,
  type Orientation,
} from "@/lib/desktop-only"
import { DEV_TRACK_FLAG, shouldSkipTracking } from "@/lib/analytics-guard"

let sessionId = ""
let visitorId: string | null = null

function getSessionId(): string {
  if (typeof window === "undefined") return ""
  if (!sessionId) {
    sessionId = sessionStorage.getItem("_typ_sid") || ""
    if (!sessionId) {
      sessionId = crypto.randomUUID()
      sessionStorage.setItem("_typ_sid", sessionId)
    }
  }
  return sessionId
}

/** 读 cookie。只用一次 split，避免正则带来的转义歧义 */
function readCookie(name: string): string | null {
  const prefix = `${name}=`
  for (const part of document.cookie.split("; ")) {
    if (part.startsWith(prefix)) return part.slice(prefix.length)
  }
  return null
}

/**
 * 把 visitor id 写进 cookie，并按需要清掉同名的 host-only 旧值。
 *
 * SameSite=Lax：从外部链接（含微信）跳进来时要能读到同一个 visitor。
 * 不加 Secure：本地 http 调试也要能写上（生产是 https，加上会让 e2e 失效）。
 *
 * Domain 必须挂到父域：nginx 让 typenow.cn 与 www.typenow.cn 同时服务同一份
 * 应用（server_name typenow.cn www.typenow.cn），而 host-only cookie 在这两个
 * host 上是**两份**，同一个人来回跳两次就变成两个 visitor_id —— 独立访客数被
 * 放大、转化率分母失真。2026-10-29 复盘时正是从这里查出「一人 19 个访客」。
 * 非本站域（本机/内网）返回 null，保持 host-only，不在别人的域上撒 cookie。
 *
 * 顺序很要紧：**先写父域，再删子域的 host-only 那份**。反过来的话两次写之间
 * 任何一次读取都可能读到旧值。删除只在子域上做，理由见
 * lib/visitor 的 needsHostOnlyCleanup —— 在 apex 上删会把刚写的删掉。
 */
function writeVisitorCookie(value: string): void {
  const maxAge = VISITOR_MAX_AGE_DAYS * 24 * 60 * 60
  const hostname = window.location.hostname
  const domain = visitorCookieDomain(hostname)
  const domainAttr = domain ? `; Domain=${domain}` : ""
  document.cookie = `${VISITOR_COOKIE}=${value}; path=/${domainAttr}; max-age=${maxAge}; SameSite=Lax`
  if (needsHostOnlyCleanup(hostname)) {
    // 同一路径、不带 Domain = 删掉 host-only 那一份。不删的话两处并存的
    // 那份旧 cookie 会继续被读到，等于这次迁移对它没生效。
    document.cookie = `${VISITOR_COOKIE}=; path=/; max-age=0; SameSite=Lax`
  }
}

/**
 * 拿到（必要时创建）本浏览器的长期 visitor id。
 *
 * 为什么要有它、以及为什么不能用 sessionId 代替：见 lib/visitor.ts 文件头。
 * 一句话是 —— sessionId 活在 sessionStorage 里，关标签页就没了，
 * 匿名事件因此数不出"人"，也没法与之后的注册串起来。
 *
 * 写 cookie 失败（隐私模式）不抛出：埋点是旁路，这次不带 visitor id 也要照常上报，
 * 服务端会存 NULL，报表按 session_id 降级统计。
 */
function getVisitorId(): string | null {
  if (typeof window === "undefined") return null
  if (visitorId) return visitorId

  try {
    const existing = parseVisitorId(readCookie(VISITOR_COOKIE))
    if (existing) {
      visitorId = existing
      // 已存在值的也要**重写一次**，否则父域迁移只对"新访客"生效：
      // 10-29 之前拿过 cookie 的人会一直带着 host-only 的那一份，
      // 一人多 id 的问题对他们最多再持续一年。
      // 值不变（还是同一个 visitor id），所以重写不会把老访客变成新访客。
      writeVisitorCookie(existing)
      return visitorId
    }

    const created = newVisitorId()
    writeVisitorCookie(created)
    // 只有确认写得进去才认这个值；写不进去下次再试，而不是让内存与 cookie 长期不一致
    visitorId = parseVisitorId(readCookie(VISITOR_COOKIE))
    return visitorId
  } catch {
    return null
  }
}

/**
 * 当前设备的类别，挂在**每个**事件的 properties 上。
 *
 * 为什么自动挂而不是让调用点自己传：要回答「扫码进来的手机用户是不是就是那些
 * 练不了一句的人」，需要**任何**漏斗都能按设备拆开。只在个别事件上带这个字段，
 * 恰恰会漏掉最关键的两步（lesson_start / practice_complete）—— 那样就只能看到
 * "有多少手机用户来了"，看不到"他们走到哪一步掉的"。
 *
 * 判定复用 lib/desktop-only 的 deviceClassOf，与练习页那条提示同源。
 * 这里直接读 matchMedia，不复用 desktop-only 的订阅快照：订阅是为渲染服务的
 * （要在设备形态变化时重渲染），埋点只需要调用这一瞬间的值。
 */
function currentDeviceClass(): DeviceClass {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "unknown"
  try {
    return deviceClassOf({
      coarsePointer: window.matchMedia("(pointer: coarse)").matches,
      noHover: window.matchMedia("(hover: none)").matches,
    })
  } catch {
    return "unknown"
  }
}

/**
 * 当前屏幕方向，与 device 一样自动挂在**每个**事件上。
 *
 * 加这个维度的直接原因：练习页按宽屏设计（见 OrientationHint），竖屏手机上
 * 打字区被压得很窄。没有这个维度时，「手机用户练不下去」到底是①手机这个
 * 设备不适合打字，还是②竖屏排不下，在数据上完全同形 —— 而这两件事的修法
 * 完全不同（前者要重设计交互，后者只要重排布局）。有了它才能量化
 * 「竖屏布局做完能救回多少人」，否则这次改动的收益永远说不清。
 *
 * 媒体查询串复用 desktop-only 的 PORTRAIT_MEDIA_QUERY：OrientationHint 判
 * 「要不要提示转横屏」用的是同一个串，两处必须同源，否则报表与提示会互相
 * 矛盾。同样只读这一瞬间的值，不订阅（订阅是给渲染用的）。
 */
function currentOrientation(): Orientation {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "unknown"
  try {
    return orientationOf(window.matchMedia(PORTRAIT_MEDIA_QUERY).matches)
  } catch {
    return "unknown"
  }
}

/**
 * 本地调试时是否显式允许上报（见 lib/analytics-guard 的 DEV_TRACK_FLAG）。
 *
 * 读 localStorage 失败（隐私模式、被策略禁用）一律当作"没打开"：
 * 这时候宁可本地看不到埋点，也不要把脏数据放进生产库。
 */
function hasDevTrackFlag(): boolean {
  try {
    return window.localStorage.getItem(DEV_TRACK_FLAG) === "1"
  } catch {
    return false
  }
}

export function track(
  event: string,
  properties?: Record<string, unknown>
): void {
  if (typeof window === "undefined") return

  // 内部机器（本机 / 内网 / dev 子域）一律不报 —— 见 lib/analytics-guard。
  //
  // 起因：2026-10-29 复盘当日数据时发现，一条 `page_view` 的 referrer 是
  // `http://localhost:3000/home` —— 本地开发环境把埋点打进了生产库，
  // 与 admin 账号一起占了当天事件量的一半以上。报表里的「今日活跃」因此
  // 长期偏高，却与真实用户无关。
  //
  // 本地确实要看埋点时，在控制台执行：
  //   localStorage.setItem("typ_track_dev", "1")
  // 刻意做成默认关闭 + 显式打开：忘记关掉的开关，默认允许等于没有闸。
  if (shouldSkipTracking(window.location.hostname, hasDevTrackFlag())) return

  try {
    fetch("/api/analytics/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event,
        // device / orientation 放在最后：它们是维度，不允许调用点覆盖成别的值，
        // 否则同一份报表里会混进两种口径。
        properties: {
          ...(properties || {}),
          device: currentDeviceClass(),
          orientation: currentOrientation(),
        },
        pageUrl: window.location.pathname,
        sessionId: getSessionId(),
        visitorId: getVisitorId(),
      }),
      keepalive: true,
    })
  } catch {
    // silently fail - analytics should never break the app
  }
}

/**
 * 点击引导 CTA（落地页/首页的行动按钮）。
 *
 * @param cta    位置标识，例如 landing_hero / landing_nav / landing_footer。
 *               **必须是稳定字符串**：它是报表的分组键，别塞文案进去（文案会改）。
 * @param target 点击后去的页面（`/login` 或 `/home`），用来区分「未登录被引导」
 *               与「已登录直接进站」。
 * @param authed 点击时是否处于登录态。
 */
export function trackCtaClick(cta: string, target: string, authed: boolean): void {
  track("cta_click", { cta, target, authed })
}

/** 登录页曝光。`from` 是来源标识（可选），用来区分「从落地页来」与直接访问。 */
export function trackLoginView(from?: string): void {
  track("login_view", { from: from ?? "" })
}

export function trackPageView(): void {
  track("page_view", {
    referrer: typeof document !== "undefined" ? document.referrer : "",
  })
}

export function trackClick(element: string, extra?: Record<string, unknown>) {
  track("click", { element, ...extra })
}

export function trackPracticeComplete(
  score: number,
  sentenceCount: number,
  scene?: string
) {
  track("practice_complete", { score, sentences_count: sentenceCount, scene })
}

export function trackSubscribeClick(plan: string, fromPage: string) {
  track("click_subscribe", { plan, from_page: fromPage })
}

export function trackSubscribeSuccess(plan: string, amount: number) {
  track("subscribe_pay_success", { plan, amount })
}

export function trackTouchNoticeShown(): void {
  // device 由 track() 自动挂上，这里不用再传
  track("touch_notice_shown")
}

export function trackTouchNoticeDismissed(): void {
  track("touch_notice_dismissed")
}

export function trackLoginSuccess(method: "phone" | "wechat") {
  track("login_success", { method })
}

// trackThemeToggle 已随深浅色切换功能一并移除（2026-10）。
// 历史数据里仍可能有 theme_toggle 事件，后台事件列表会把未知事件名原样展示。

// ─── 首启漏斗（见 src/lib/analytics-events 的 FUNNEL_STEPS） ──────────────────
//
// 这几个事件此前**只有 helper 定义、没有任何调用点**，所以线上
// /admin/analytics 的「热门页面」永远是空的。现在接上真实调用。
//
// 注意这里**没有** register_success：注册这件事只有服务端知道（渠道、微信 scene、
// 首触来源都在服务端那一步），所以它由 lib/analytics-server.ts 在建号时写入，
// 不走这个客户端 helper。数量以 users 表为权威，事件只补渠道与时序。

/** 打开课程详情页。这是「注册了但没开始学」的第一个分界点。 */
export function trackCourseOpen(courseId: string) {
  track("course_open", { courseId })
}

/** 进入练习页（开始练某一课时）。 */
export function trackLessonStart(courseId: string, lessonId: string) {
  track("lesson_start", { courseId, lessonId })
}

/**
 * 离开练习页（见 lib/analytics-events 的 lesson_exit）。
 *
 * 这是「进了练习却没练完」那段空白的唯一补丁：没有它，`lesson_start` 与
 * `practice_complete` 之间什么都看不见 —— 2026-10-29 当天 38 次进入、0 次练完，
 * 却分不清是"点进来就退"还是"练到第 3 句退"。
 *
 * `progress` 是**已完成句数**（不是当前下标），`total` 是这节课的句数。
 * 用完成句数而不是下标，是为了让「一句没练就退」明确落在 0：
 * 下标对第一句也是 0，两者混在一起就分不出来了。
 */
export function trackLessonExit(input: {
  courseId: string
  lessonId: string
  mode: string
  /** 已完成句数 */
  progress: number
  /** 本课总句数 */
  total: number
  /** 当前停在第几句（1 基；一句没练时为 0） */
  index: number
  /** 是否练完了整节课 */
  completed: boolean
  /** 在本次练习页停留的毫秒数 */
  durationMs: number
}) {
  track("lesson_exit", { ...input })
}

/** 付费墙出现（非会员免费时长用完）。reason 区分触发场景。 */
export function trackPaywallShown(reason: "trial_end" | "trial_available") {
  track("paywall_shown", { reason })
}

/** 领取体验会员成功。 */
export function trackTrialClaimed(days: number) {
  track("trial_claimed", { days })
}

/** 看过定价页。 */
export function trackPricingView() {
  track("pricing_view", {})
}

/**
 * 零练习新用户在首页点了「开始第一课」。
 *
 * 为什么要单独一个事件，而不是复用 lesson_start：这是**新用户漏斗的第一跳**，
 * 而 lesson_start 在练习页里触发、老用户也一直在发，两者混在一个事件里就再也
 * 算不出「看到推荐卡的人里有多少真的开始了」这个转化率。
 * 它对应 api/home/starter 那个推荐接口 —— 卡片没出现就不会有这个事件，
 * 所以「卡片曝光 → 点击」的分母也能反推出来。
 */
export function trackStarterStart(source: "starter_card", courseId: string, lessonId: string) {
  track("starter_start", { source, courseId, lessonId })
}
