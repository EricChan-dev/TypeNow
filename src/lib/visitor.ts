import { SITE_HOST } from "@/lib/site"

/**
 * 匿名访客标识（visitor id）。
 *
 * 要解决的问题：埋点里的匿名事件此前只有 sessionId，而它存在 sessionStorage 里 ——
 * 关掉标签页就没了，多开标签页还各自一个。于是匿名的数据只能数 PV 和"会话数"，
 * 数不出人数，更没法回答"这个访客后来注册了吗"。没有稳定身份，匿名流量就只是
 * 一堆无法归人的记录，首启漏斗也就只能从「注册」那一步开始画。
 *
 * 所以这里多一个一年期的 cookie，把同一个人跨会话、跨标签页串成同一个 visitor。
 *
 * 几条刻意的取舍（与 lib/first-touch.ts 同一套路）：
 *
 * 1. **和首触 cookie 分开存**，不合并。首触是「最早从哪个渠道来」，写一次就冻住；
 *    visitor 是「这台浏览器是谁」，从头到尾不变。两者生命周期与语义都不同，
 *    合成一个 cookie 会让"清掉归因"顺带"换一个人"。
 *
 * 2. **只接受自己生成的 UUID 格式**。cookie 是可控输入，放行任意字符串等于让人
 *    随便往 visitor_id 列里灌垃圾、凭空造出无数个"访客"，报表的独立访客数随即失真。
 *    这里不是安全边界（客户端本来就能改），但至少保证格式与长度可控。
 *
 * 3. **cookie 不是 HttpOnly**：必须由 JS 写在首次浏览那一刻（同 first-touch）。
 *
 * 4. 读不到 visitor_id 时（旧数据、隐私模式、拦截器）**不报错也不丢事件**，
 *    报表侧用 COALESCE(visitor_id, session_id) 兜底降级。
 */

/** cookie 名。带 typ_ 前缀与其它 cookie 区分开 */
export const VISITOR_COOKIE = "typ_vid"

/** 一年。visitor 是"这台浏览器是谁"的稳定标识，比归因链路上的任何 cookie 都长是应该的 */
export const VISITOR_MAX_AGE_DAYS = 365

/** analytics_events.visitor_id 的列宽（见 lib/db/schema.ts） */
export const VISITOR_ID_MAX_LENGTH = 64

/** 只认标准 UUID（crypto.randomUUID 的输出） */
const VISITOR_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** 造一个新 visitor id。crypto.randomUUID 在浏览器与 Node 18+ 都是全局可用的 */
export function newVisitorId(): string {
  return crypto.randomUUID()
}

/** 是不是一个可用的 visitor id（格式与长度都合规） */
export function isVisitorId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length === 36 &&
    VISITOR_ID_PATTERN.test(value)
  )
}

/**
 * 解析 cookie 里的值。非法/缺失一律返回 null —— 调用方据此决定"重新生成"
 * 还是"这次不带 visitor"。
 *
 * 不接受 URL 编码：cookie 值是 UUID，没有需要转义的字符；做一次
 * decodeURIComponent 只会让 `%zz` 之类的输入抛错，反而多一条崩溃路径。
 */
export function parseVisitorId(raw: string | null | undefined): string | null {
  return isVisitorId(raw) ? raw : null
}

/**
 * 本站允许共享 visitor 的注册域。
 *
 * 为什么不能"取 eTLD+1"：`document.cookie` 带 Domain 时若写成公共后缀
 * （github.io、com.cn 这类）会被浏览器直接拒绝，写错成别人的父域还可能造成越权
 * 共享。所以这里仍然是一个**显式配置值**，只是从写死改成跟随 `NEXT_PUBLIC_SITE_URL`
 * （见 src/lib/site.ts）：站点当前跑在哪个域，就把 cookie 挂在哪个域上。
 *
 * 换域名时不会静默降级 —— 配置错了的表现是"同一人被算成多个访客"，正是当初
 * 要修的问题，所以这个值只有一处来源，别再在别处硬编码域名。
 */
export const SHARED_COOKIE_APEX = SITE_HOST.replace(/^www\./, "")

/**
 * visitor cookie 该挂在哪个 Domain 上。
 *
 * 起因（2026-10-29 复盘）：nginx 里 `server_name typenow.cn www.typenow.cn;`
 * 让同一份应用同时服务**两个 host**，而 cookie 之前是 host-only 的 ——
 * 浏览器对 apex 与 www 各存一份，同一个人从 www 进、再从 apex 进，就变成
 * 两个 visitor_id。报表上「独立访客」被直接放大，转化率的分母随之失真。
 * 修法是把 cookie 挂到 `typenow.cn` 这个父域上，apex 与所有子域共用一份。
 *
 * 返回 null 表示"不设 Domain"（host-only）：
 *   · 本机 / 内网调试 —— 设了也没意义，而且 localhost 无法挂父域
 *   · 非本站域名 —— 绝不在别人的域上撒 cookie
 *
 * @param hostname `location.hostname`（不带端口、不带协议）
 */
export function visitorCookieDomain(hostname: string): string | null {
  const host = (hostname || "").trim().toLowerCase()
  if (!host) return null
  if (host === SHARED_COOKIE_APEX) return SHARED_COOKIE_APEX
  // 只挂自家子域（含 www / dev / 未来的任何子域），且不能是 typenow.cn.evil.com
  if (host.endsWith(`.${SHARED_COOKIE_APEX}`)) return SHARED_COOKIE_APEX
  return null
}

/**
 * 迁移时要不要顺手删掉旧的 host-only cookie —— **只在子域上删**。
 *
 * 这个区分不是洁癖，是因为在 apex 上删会把唯一一份也删掉：
 *
 *   · 在 `www.typenow.cn` 上，host-only 那份的 domain 是 `www.typenow.cn`，
 *     与父域的 `typenow.cn` 是**两个 key**，两份能并存 —— 必须删掉旧的，
 *     否则读哪一份取决于浏览器，等于没修。
 *   · 在 `typenow.cn` 上，host-only 的 domain 就是 `typenow.cn`，与
 *     `Domain=typenow.cn` 是**同一个 key**：带 Domain 的写入本身就会覆盖旧值，
 *     再补一次"删除 host-only"（不带 Domain）反而会把刚写好的那份删掉，
 *     用户下次进来就成了新访客 —— 比"一人两个 id"严重得多。
 */
export function needsHostOnlyCleanup(hostname: string): boolean {
  const host = (hostname || "").trim().toLowerCase()
  if (!host || host === SHARED_COOKIE_APEX) return false
  return host.endsWith(`.${SHARED_COOKIE_APEX}`)
}
