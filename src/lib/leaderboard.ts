/**
 * 排行榜的时间窗口、数值格式化与名次计算 —— 纯逻辑，不碰数据库。
 *
 * 抽成独立模块的原因：这三件事都有「错一天/错一名」的静默风险，
 * 放在路由里就只能靠起服务手测；放这里可以直接单测跨年、跨月、并列名次。
 *
 * ── 时间口径（与全站一致，见 lib/practice-stats.ts 文件头）──────────────
 *
 * 周榜 = 本周一 00:00（上海）；月榜 = 本月 1 号 00:00（上海）。
 * 两种榜都返回一对值：
 *   · dateStr       —— 上海日历日 "YYYY-MM-DD"，给 coin_logs.date（varchar）用；
 *   · startDateTime —— 该日 00:00 的绝对时刻，给 practice_records.created_at（DATETIME）用。
 * 两个字段必须来自同一个起点，否则「句数」和「时长」两个榜会各自漂移。
 */
import { shanghaiDayStart, shiftShanghaiDate, toShanghaiDateStr } from "@/lib/practice-stats"

export type LeaderboardPeriod = "week" | "month"
export type LeaderboardMetric = "sentences" | "duration"

export const LEADERBOARD_PERIODS: readonly LeaderboardPeriod[] = ["week", "month"]
export const LEADERBOARD_METRICS: readonly LeaderboardMetric[] = ["sentences", "duration"]

/** 榜单长度：只展示前 50 名。 */
export const LEADERBOARD_TOP_N = 50

export function isLeaderboardPeriod(v: unknown): v is LeaderboardPeriod {
  return v === "week" || v === "month"
}

export function isLeaderboardMetric(v: unknown): v is LeaderboardMetric {
  return v === "sentences" || v === "duration"
}

/**
 * 某个上海日历日是星期几（0=周日 … 6=周六）。
 *
 * 不能用 `new Date(\`${dateStr}T00:00:00+08:00\`).getUTCDay()`：那算的是
 * 「该绝对时刻在 UTC 下的星期」，跨时区时会整体偏一天。这里改用 UTC 构造
 * 同名的年月日，取到的就是「这个日历日自己的星期」。
 */
function weekdayOfShanghaiDate(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/**
 * 计算榜单起点。
 *
 * 周榜以**周一**为一周开始（中国习惯，也是账期口径），所以周日的
 * 「本周一」要回退 6 天，而周一当天回退 0 天。
 */
export function leaderboardWindow(
  period: LeaderboardPeriod,
  now: Date = new Date()
): { dateStr: string; startDateTime: Date } {
  const todayStr = toShanghaiDateStr(now)

  let startDateStr: string
  if (period === "week") {
    const dow = weekdayOfShanghaiDate(todayStr)
    const back = (dow + 6) % 7 // 周一→0 … 周日→6
    startDateStr = shiftShanghaiDate(todayStr, -back)
  } else {
    // 本月 1 号：直接截字符串，避免再做一次时区换算
    startDateStr = `${todayStr.slice(0, 7)}-01`
  }

  return { dateStr: startDateStr, startDateTime: shanghaiDayStart(startDateStr) }
}

/**
 * 榜面数值的展示文案。
 *
 * - sentences → 「N 句」
 * - duration  → 秒；<1 小时按分钟，整小时不拖「0 分」
 *
 * 时长按分钟向下取整：向上取整会让只练了 20 秒的人显示「1 分钟」，
 * 累计一整榜都偏高，不如诚实说「0 分钟」。
 */
export function leaderboardValueLabel(metric: LeaderboardMetric, value: number): string {
  const n = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  if (metric === "sentences") return `${n} 句`

  const minutes = Math.floor(n / 60)
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest > 0 ? `${hours} 小时 ${rest} 分` : `${hours} 小时`
}

/**
 * 密集排名：同值同名次，名次不跳号（1,1,2 而不是 1,1,3）。
 *
 * 传入的数组必须已按数值降序排好；返回与之一一对应的名次数组。
 * 排行榜里并列不跳号是常见的社交产品口径 —— 跳号会让一屏内出现「第 7 名」
 * 却只有 5 个人，看着像掉数据。
 */
export function assignDenseRanks(values: number[]): number[] {
  const ranks: number[] = []
  let rank = 0
  let prev: number | null = null
  for (const v of values) {
    if (prev === null || v !== prev) {
      rank += 1
      prev = v
    }
    ranks.push(rank)
  }
  return ranks
}

/**
 * 某个值在降序榜里的名次 = 「严格大于它的**不同数值**个数 + 1」。
 *
 * 用于「我的排名」：我不在前 50 名里时也要能算出名次，而不是永远显示未上榜。
 * 注意去重的是**数值**不是人：五个人都是 120 句，则第 6 个人的名次是 2。
 */
export function rankOfValue(sortedValuesDesc: number[], value: number): number {
  const distinctGreater = new Set<number>()
  for (const v of sortedValuesDesc) {
    if (v > value) distinctGreater.add(v)
    else break // 已降序，后面不可能再有大值
  }
  return distinctGreater.size + 1
}
