import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  LEADERBOARD_METRICS,
  LEADERBOARD_PERIODS,
  LEADERBOARD_TOP_N,
  assignDenseRanks,
  isLeaderboardMetric,
  isLeaderboardPeriod,
  leaderboardValueLabel,
  leaderboardWindow,
  rankOfValue,
} from "@/lib/leaderboard"
import { shanghaiDayStart } from "@/lib/practice-stats"

/**
 * 排行榜（批次 E）。
 *
 * 这一页真正会静默出错的地方只有两处，都在 lib/leaderboard.ts 里：
 *   · 时间窗口错一天 —— 用户看到"周榜"却含着上周日的记录，不会有人报错；
 *   · 并列名次错位 —— 五个 120 句的人占掉 1-5 名，第六个人显示第 6 名，
 *     榜单看起来像掉了数据。
 * 所以纯函数部分测得细，路由/页面只锁"口径别被改坏"的源码标记。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

/** 去掉注释再断言，避免注释里提到某个词就误判通过。 */
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

/** 取"上海某天中午"这个绝对时刻，避开日界，让用例只考验窗口逻辑。 */
const shanghaiNoon = (dateStr: string) => new Date(`${dateStr}T12:00:00+08:00`)

describe("leaderboardWindow：周榜以周一为起点", () => {
  it("周三落在本周一", () => {
    // 2026-10-21 是周三
    const w = leaderboardWindow("week", shanghaiNoon("2026-10-21"))
    expect(w.dateStr).toBe("2026-10-19")
  })

  it("周一当天就是起点，不回退", () => {
    const w = leaderboardWindow("week", shanghaiNoon("2026-10-19"))
    expect(w.dateStr).toBe("2026-10-19")
  })

  it("周日要回退 6 天（不是 0 天，这是最容易写错的一格）", () => {
    // 2026-10-25 是周日；此前 6 天 = 10-19 周一
    const w = leaderboardWindow("week", shanghaiNoon("2026-10-25"))
    expect(w.dateStr).toBe("2026-10-19")
  })

  it("跨年：2027-01-01（周五）的起点是 2026-12-28（周一）", () => {
    const w = leaderboardWindow("week", shanghaiNoon("2027-01-01"))
    expect(w.dateStr).toBe("2026-12-28")
  })

  it("跨月：2026-03-01（周日）的起点落在 2 月", () => {
    const w = leaderboardWindow("week", shanghaiNoon("2026-03-01"))
    expect(w.dateStr).toBe("2026-02-23")
  })
})

describe("leaderboardWindow：月榜取本月 1 号", () => {
  it("月中", () => {
    expect(leaderboardWindow("month", shanghaiNoon("2026-10-21")).dateStr).toBe("2026-10-01")
  })

  it("1 号当天就是起点", () => {
    expect(leaderboardWindow("month", shanghaiNoon("2026-10-01")).dateStr).toBe("2026-10-01")
  })

  it("跨年：1 月 1 号取当年 1 月 1 号", () => {
    expect(leaderboardWindow("month", shanghaiNoon("2027-01-01")).dateStr).toBe("2027-01-01")
  })

  it("12 月 31 号仍在 12 月 1 号", () => {
    expect(leaderboardWindow("month", shanghaiNoon("2026-12-31")).dateStr).toBe("2026-12-01")
  })
})

describe("leaderboardWindow：dateStr 与 startDateTime 必须同源", () => {
  // 句数榜用 startDateTime（DATETIME 列），时长榜用 dateStr（varchar 日历日）。
  // 两个值一旦不同源，两个榜的窗口就会各自漂移，且没人会立刻发现。
  it("startDateTime 恰为该日上海 00:00", () => {
    for (const now of ["2026-10-21", "2027-01-01", "2026-03-01"]) {
      for (const period of LEADERBOARD_PERIODS) {
        const w = leaderboardWindow(period, shanghaiNoon(now))
        expect(w.startDateTime.getTime()).toBe(shanghaiDayStart(w.dateStr).getTime())
      }
    }
  })

  it("深夜时刻不会被算成前一天（UTC 与上海差 8 小时）", () => {
    // 上海 00:30 在 UTC 还是前一天 16:30，用 UTC 日期算窗口就会整体错一天
    expect(leaderboardWindow("month", new Date("2026-10-01T00:30:00+08:00")).dateStr).toBe(
      "2026-10-01"
    )
    expect(leaderboardWindow("month", new Date("2026-09-30T23:30:00+08:00")).dateStr).toBe(
      "2026-09-01"
    )
  })
})

describe("leaderboardValueLabel", () => {
  it("句数直接带单位", () => {
    expect(leaderboardValueLabel("sentences", 0)).toBe("0 句")
    expect(leaderboardValueLabel("sentences", 137)).toBe("137 句")
  })

  it("时长不足 1 小时只显示分钟", () => {
    expect(leaderboardValueLabel("duration", 0)).toBe("0 分钟")
    expect(leaderboardValueLabel("duration", 59)).toBe("0 分钟") // 向下取整，不虚报
    expect(leaderboardValueLabel("duration", 600)).toBe("10 分钟")
    expect(leaderboardValueLabel("duration", 3599)).toBe("59 分钟")
  })

  it("整小时不拖「0 分」", () => {
    expect(leaderboardValueLabel("duration", 3600)).toBe("1 小时")
    expect(leaderboardValueLabel("duration", 7200)).toBe("2 小时")
  })

  it("有零头显示「X 小时 Y 分」", () => {
    expect(leaderboardValueLabel("duration", 5400)).toBe("1 小时 30 分")
    expect(leaderboardValueLabel("duration", 3600 + 60 * 5)).toBe("1 小时 5 分")
  })

  it("脏值按 0 处理，不产出 NaN", () => {
    expect(leaderboardValueLabel("duration", Number.NaN)).toBe("0 分钟")
    expect(leaderboardValueLabel("duration", -5)).toBe("0 分钟")
    expect(leaderboardValueLabel("sentences", Number.NaN)).toBe("0 句")
  })
})

describe("assignDenseRanks：并列同名次且不跳号", () => {
  it("无并列时退化成 1..n", () => {
    expect(assignDenseRanks([100, 90, 80])).toEqual([1, 2, 3])
  })

  it("两人并列第一，第三人仍是第 2 名（不是第 3）", () => {
    expect(assignDenseRanks([100, 100, 80])).toEqual([1, 1, 2])
  })

  it("多人同分", () => {
    expect(assignDenseRanks([120, 120, 120, 120, 120, 30])).toEqual([1, 1, 1, 1, 1, 2])
  })

  it("空榜不报错", () => {
    expect(assignDenseRanks([])).toEqual([])
  })
})

describe("rankOfValue：不在榜内也能算出名次", () => {
  it("比我大的都是别人时按人数算", () => {
    expect(rankOfValue([200, 180, 150], 100)).toBe(4)
  })

  it("去重的是数值不是人：五个 120 之上，我是第 2 名", () => {
    expect(rankOfValue([120, 120, 120, 120, 120], 100)).toBe(2)
  })

  it("与最高分并列时是第 1 名", () => {
    expect(rankOfValue([120, 100], 120)).toBe(1)
  })

  it("空榜时是第 1 名", () => {
    expect(rankOfValue([], 0)).toBe(1)
  })
})

describe("类型守卫与常量", () => {
  it("只认两个周期与两个指标", () => {
    expect(isLeaderboardPeriod("week")).toBe(true)
    expect(isLeaderboardPeriod("month")).toBe(true)
    expect(isLeaderboardPeriod("year")).toBe(false)
    expect(isLeaderboardPeriod(null)).toBe(false)
    expect(isLeaderboardMetric("sentences")).toBe(true)
    expect(isLeaderboardMetric("duration")).toBe(true)
    expect(isLeaderboardMetric("words")).toBe(false)
  })

  it("榜单长度上限为 50", () => {
    expect(LEADERBOARD_TOP_N).toBe(50)
    expect(LEADERBOARD_PERIODS).toEqual(["week", "month"])
    expect(LEADERBOARD_METRICS).toEqual(["sentences", "duration"])
  })
})

describe("接口口径（源码标记）", () => {
  const route = stripComments(read("src/app/api/leaderboard/route.ts"))

  it("须登录且库已配置", () => {
    expect(route).toContain("getSession()")
    expect(route).toContain("Unauthorized")
    expect(route).toContain("DB not configured")
  })

  it("非法参数直接 400，不静默回退", () => {
    expect(route).toContain("isLeaderboardPeriod(periodRaw)")
    expect(route).toContain("isLeaderboardMetric(metricRaw)")
    expect(route).toContain("status: 400")
  })

  it("句数榜按 created_at >= startDateTime 聚合 practice_records", () => {
    expect(route).toContain("practiceRecords")
    expect(route).toContain("COUNT(*)")
    expect(route).toContain("gte(practiceRecords.createdAt, startDateTime)")
  })

  it("时长榜只算 type='sentence' 且按上海日历日过滤 coin_logs", () => {
    expect(route).toContain("coinLogs")
    expect(route).toContain('eq(coinLogs.type, "sentence")')
    expect(route).toContain("gte(coinLogs.date, dateStr)")
    expect(route).toContain("durationSeconds")
  })

  it("管理员不上榜，且排不到名次的脏值不当成数字比较", () => {
    expect(route).toContain('eq(users.role, "user")')
    expect(route).toContain("Number(r.value) || 0")
  })

  it("限制 50 条，名次在应用层算（不依赖 MySQL 窗口函数）", () => {
    expect(route).toContain("LEADERBOARD_TOP_N")
    expect(route).toContain("limit(LEADERBOARD_TOP_N)")
    expect(route).toContain("assignDenseRanks(")
    expect(route).toContain("rankOfValue(")
  })

  it("me 带上 userId，前端才能精确高亮自己那一行", () => {
    expect(route).toContain("me: { userId: meId, rank: myRank, value: myValue, inBoard }")
  })
})

describe("页面与界面（源码标记）", () => {
  it("页面鉴权后再渲染客户端组件", () => {
    const page = stripComments(read("src/app/home/leaderboard/page.tsx"))
    expect(page).toContain("getCurrentUser")
    expect(page).toContain('redirect("/login")')
    expect(page).toContain("LeaderboardClient")
  })

  it("界面当前是「暂未开放」占位（2026-10 起）", () => {
    // 2026-10：练习数据量太少，榜单撑不起来，界面收成占位页。
    // 原「周/月 × 句数/时长」四切换 + 领奖台 + 我的排名卡的断言随之失效，
    // 改为钉住占位态；后端 /api/leaderboard 未动，见下面的接口口径用例。
    const client = stripComments(read("src/components/home/LeaderboardClient.tsx"))
    expect(client).toContain("暂未开放")
    expect(client).toContain("排行榜")
    // 旧的四切换 / 领奖台必须真的下线，而不是只把文案换个地方
    for (const gone of ["周榜", "月榜", "我的排名", "podiumOrder"]) {
      expect(client, `占位态不该再出现「${gone}」`).not.toContain(gone)
    }
  })

  it("只展示 name / avatar / 聚合值，不暴露手机号", () => {
    const client = stripComments(read("src/components/home/LeaderboardClient.tsx"))
    expect(client).not.toContain("phone")
    expect(client).not.toContain("mobile")
    expect(client).not.toContain("openid")
  })
})

describe("导航收起（2026-10-26）", () => {
  it("排行榜再次从侧边栏收起（批次 E4 曾恢复）", () => {
    // 2026-10-26 用户要求再次收起（先别删）：页面与接口未动，URL 直达仍可用；
    // 界面本来就是「暂未开放」占位页（见上面的占位态用例）。恢复方式见
    // nav-groups.ts 顶部「2026-10-26：摘除笔记本与排行榜」段。
    const nav = stripComments(read("src/components/home/nav-groups.ts"))
    expect(nav).not.toContain('key: "/home/leaderboard"')
    expect(nav).not.toContain("排行榜")
    expect(nav).not.toContain("Trophy")
  })

  it("hidden-features 的断言已翻转回来：feed/typing/排行榜都隐藏", () => {
    // 这条同时钉住"翻转"这件事本身 —— 只改 nav 不改测试，全量回归会红；
    // 只改测试不改 nav，这里会红。两边必须一起动。
    const test = stripComments(read("src/__tests__/hidden-features.test.ts"))
    expect(test).toContain('not.toContain(\'key: "/home/feed"\')')
    expect(test).toContain('not.toContain(\'key: "/home/typing"\')')
    expect(test).toContain('not.toContain(\'key: "/home/leaderboard"\')')
  })
})
