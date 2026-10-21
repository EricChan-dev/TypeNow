/**
 * 免费用户的每日练习时长额度 —— **数值唯一事实源**。
 *
 * 2026-10 调整：免费档从「每课试学前 5 句」（内容截断，lib/free-trial 已删除）
 * 改为「每天 30 分钟」（时间额度）。30 分钟内全站课程完整可用；额度用完当天
 * 停止练习，次日 0 点（上海日历日，与打卡/金币统计同口径）自动重置。
 *
 * 本模块**纯函数、无服务端依赖**：API 路由用它算状态，客户端组件用它做
 * 倒计时与文案。所有对外文案（会员页、落地页、课程详情、AI 知识库）的
 * 「30 分钟」都必须从这里插值，禁止手写数字 —— 否则额度一调，全站口径漂移。
 *
 * 服务端的记账与额度判定在 `lib/free-time-server`（依赖 db，不能进浏览器 bundle）。
 */

/** 免费用户每天可练习的分钟数。 */
export const FREE_PRACTICE_MINUTES_PER_DAY = 30

/** 同上，秒数口径（服务端记账与剩余量计算都用它）。 */
export const FREE_PRACTICE_SECONDS_PER_DAY = FREE_PRACTICE_MINUTES_PER_DAY * 60

/** 免费额度的对外文案（「每天 30 分钟」），展示端一律插值引用。 */
export const FREE_TIER_DAILY_LABEL = `每天 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟`

/**
 * 客户端心跳节拍（秒）：练习活跃（计时器在走）时每隔这么久向
 * `POST /api/free-time` 报一次「还在练」。
 */
export const FREE_TIME_BEAT_SECONDS = 15

/**
 * 服务端两拍之间的**最大记账间隔**（秒）。
 *
 * 记账口径刻意不信任客户端传的秒数：客户端只报「心跳」，服务端用
 * `now - last_beat_at` 自己量时间。这个上限挡两件事：
 *   - 用户挂后台/关页后很久才回来 —— 那段没练的时间不该计入额度；
 *   - 异常客户端一口气补报 —— 不允许一次心跳把额度刷掉一大截。
 * 正常节拍（15 秒）远低于上限，真实练习时间被完整记账。
 */
export const FREE_TIME_MAX_BEAT_GAP_SECONDS = 60

/** 免费时长的服务端状态。会员为「不限时长」，调用方拿到 null 即表示不限。 */
export interface FreeTimeInfo {
  /** 每日额度（秒），恒等于 FREE_PRACTICE_SECONDS_PER_DAY */
  limitSeconds: number
  /** 今天已用秒数（上海日历日口径） */
  usedSeconds: number
  /** 今天剩余秒数，已夹到 ≥ 0 */
  remainingSeconds: number
  /** 额度是否已用完（usedSeconds >= limitSeconds） */
  exhausted: boolean
}

/** 把任意来源的秒数收敛成非负整数（DB 脏值 / 客户端乱传都不抛异常）。 */
export function normalizeUsedSeconds(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.trunc(n)
}

/**
 * 由「已用秒数」推导免费时长的完整状态。
 *
 * 已用允许略超额度（跨额度那一拍真实发生了），但 remaining 一律夹到 0，
 * exhausted 判 `usedSeconds >= limitSeconds` —— 显示与判定同源，不会出现
 * 「显示还剩 3 秒却已经被拦」的矛盾。
 */
export function freeTimeInfo(
  usedSeconds: number,
  limitSeconds: number = FREE_PRACTICE_SECONDS_PER_DAY,
): FreeTimeInfo {
  const used = normalizeUsedSeconds(usedSeconds)
  return {
    limitSeconds,
    usedSeconds: used,
    remainingSeconds: Math.max(0, limitSeconds - used),
    exhausted: used >= limitSeconds,
  }
}

/** 剩余时长的展示格式：mm:ss（练习页底栏与付费墙共用）。 */
export function formatRemainingSeconds(seconds: number): string {
  const s = Math.max(0, Math.trunc(seconds))
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`
}
