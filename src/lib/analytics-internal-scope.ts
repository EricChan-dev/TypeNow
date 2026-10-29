/**
 * 「内部流量」口径的纯常量与解析（**不依赖数据库**）。
 *
 * 为什么和 lib/analytics-internal 分开：那个文件要构造 SQL，必然 import
 * `drizzle-orm` 与 `db/schema`；而后台的筛选下拉框是客户端组件，一旦
 * 从那里 import，drizzle + schema 会被打进浏览器包（schema 还会把整份表定义
 * 连同服务端才有的依赖一起拖进去）。所以口径的**字面值**放这里，
 * 需要拼 SQL 的一方再从 analytics-internal 里取。
 *
 * 两份文件共用同一组常量（analytics-internal 从这里 re-export），
 * 不存在"界面写 hide、接口认 hidden"这类只能靠人眼对齐的错位。
 */

/** 口径：隐藏内部流量（默认）/ 全部 / 只看内部。 */
export const INTERNAL_SCOPES = ["hide", "all", "only"] as const
export type InternalScope = (typeof INTERNAL_SCOPES)[number]

export const INTERNAL_SCOPE_LABELS: Record<InternalScope, string> = {
  hide: "隐藏内部流量",
  all: "含内部流量",
  only: "仅内部流量",
}

/**
 * 从 URL 查询参数解析口径，缺省是 **hide**。
 *
 * 默认隐藏而不是默认全量：报表的第一用途是看真实业务，而"自己人"的浏览
 * 恰恰是最容易混进来、也最没有信息量的部分。需要自查时可以显式切到 all。
 */
export function parseInternalScope(searchParams: URLSearchParams): InternalScope {
  const raw = (searchParams.get("internal") ?? "").trim()
  return (INTERNAL_SCOPES as readonly string[]).includes(raw) ? (raw as InternalScope) : "hide"
}
