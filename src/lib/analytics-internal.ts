/**
 * 报表侧的「内部流量」口径。
 *
 * 与 lib/analytics-guard 的分工要分清，两者解决的不是同一件事：
 *
 *   · analytics-guard（客户端）—— **这台机器不该产生数据**。本机、内网、
 *     dev 子域的浏览器根本不上报，从源头掐掉。它拦的是"本地开发往生产库写"，
 *     2026-10-29 复盘时看到一条 referrer 是 `http://localhost:3000/home`
 *     的 page_view，正是这一类的漏网之鱼。
 *
 *   · 本模块（服务端）—— **这个人不该算进业务口径**。我们自己（admin 账号）
 *     和 dev 渠道建的测试号，用的一定是正常域名，客户端那道闸拦不到；
 *     但把它们算进「今日活跃 / 转化率」会让报表长期虚高。2026-10-29 当天
 *     168 条事件里有 89 条（53%）来自一个 admin 账号。
 *
 * 为什么判定只看 `users.role` 与 `users.signup_channel`，不看 IP / UA：
 * 那两个维度会误伤共用出口 IP 的真实用户（公司、学校、运营商 NAT），
 * 而"自己人"在这两列上是确定无疑的。
 *
 * 为什么用裸 SQL 子查询而不是 drizzle 的 inArray + select：
 * `buildEventWhere` 是**纯函数**（单测直接渲染 SQL 文本，不连库），
 * 拿不到 db 实例。这里只引用 `users` 一张表、且子查询里的表名是字面量，
 * 不存在 funnel 路由注释里那个"单表查询被剥掉表限定符"的坑。
 */

import { sql, type SQL } from "drizzle-orm"
import { analyticsEvents } from "@/lib/db/schema"
import type { InternalScope } from "@/lib/analytics-internal-scope"

/**
 * 口径的字面值与解析放在 analytics-internal-scope（纯常量、不依赖 drizzle），
 * 这样后台筛选下拉框（客户端组件）可以直接引用，不会把 schema 打进浏览器包。
 * 这里 re-export，服务端调用方仍然只需要 import 本文件。
 */
export {
  INTERNAL_SCOPES,
  INTERNAL_SCOPE_LABELS,
  parseInternalScope,
  type InternalScope,
} from "@/lib/analytics-internal-scope"

/** 内部账号的注册渠道（见 users.signup_channel；本地 dev-login 建的号都是这个） */
export const INTERNAL_SIGNUP_CHANNEL = "dev"

/** 内部账号的角色 */
export const INTERNAL_ROLE = "admin"

/**
 * 「内部账号 id」子查询。
 *
 * 用 EXISTS 之外的形式（IN 子查询）是因为 MySQL 8 对 IN 子查询有半连接优化，
 * 在这个数据量下两者没有差别，而 IN 写出来更短、更容易在日志里读懂。
 */
const INTERNAL_USER_IDS_SQL = `SELECT id FROM users WHERE role = '${INTERNAL_ROLE}' OR signup_channel = '${INTERNAL_SIGNUP_CHANNEL}'`

/** 内部账号判定表达式（**作用在 users 表本身上**，不含子查询）。 */
const INTERNAL_USERS_PREDICATE = `role = '${INTERNAL_ROLE}' OR signup_channel = '${INTERNAL_SIGNUP_CHANNEL}'`

/**
 * 外部账号判定表达式。
 *
 * 为什么不用 `NOT (内部谓词)`：`signup_channel` 可为 NULL（历史用户、手机号注册），
 * 而 SQL 里 `NOT (FALSE OR NULL)` 结果是 **NULL 而不是 TRUE** —— 直接取反会把
 * 所有没填渠道的真实用户一起判掉。这个错误在报表上表现为「注册数突然腰斩」，
 * 极难联想到是三值逻辑。所以这里显式写出 NULL 分支。
 */
const EXTERNAL_USERS_PREDICATE = `role <> '${INTERNAL_ROLE}' AND (signup_channel IS NULL OR signup_channel <> '${INTERNAL_SIGNUP_CHANNEL}')`

/**
 * 构造内部流量过滤条件（作用在 analytics_events 上）。
 *
 * **匿名事件永远保留**：拿不到 user_id 的行既可能是真实访客，也可能是内部机器，
 * 无法区分 —— 而匿名流量正是获客漏斗的顶端，宁可多算也不能整段删掉。
 * 真正能把它们分开的是客户端那道闸（从源头不上报），不是这里。
 *
 * 返回 undefined 表示不加条件（scope=all）。
 */
export function internalScopeWhere(scope: InternalScope): SQL | undefined {
  if (scope === "all") return undefined
  const inInternal = sql`${analyticsEvents.userId} IN (${sql.raw(INTERNAL_USER_IDS_SQL)})`
  if (scope === "only") return inInternal
  // hide：匿名（NULL）保留，内部账号排除。
  // 注意 SQL 三值逻辑：`NULL NOT IN (...)` 是 NULL 而不是 TRUE，所以必须
  // 显式写出 `IS NULL` 分支，否则所有匿名事件会被静默丢掉 —— 而这个错误
  // 在报表上只表现为"匿名流量突然归零"，极难与"真的没人来"区分。
  return sql`(${analyticsEvents.userId} IS NULL OR ${analyticsEvents.userId} NOT IN (${sql.raw(INTERNAL_USER_IDS_SQL)}))`
}

/**
 * 内部流量口径 —— **作用在 users 表上**（不是 analytics_events）。
 *
 * 漏斗是同期群口径：先圈出「这段时间注册的用户」，再看他们做了什么。
 * 圈人那一步如果不过滤，admin 与 dev 测试号就会作为"新注册用户"进入分母，
 * 而他们通常不会有 practice_complete / 付费 —— 转化的每一步都被稀释。
 *
 * 返回 undefined 表示不加条件（scope=all）。
 */
export function internalUsersWhere(scope: InternalScope): SQL | undefined {
  if (scope === "all") return undefined
  if (scope === "only") return sql.raw(INTERNAL_USERS_PREDICATE)
  return sql.raw(EXTERNAL_USERS_PREDICATE)
}
