/**
 * 经营看板的口径计算（src/lib/finance.ts）。
 *
 * 这个模块是全站金额数字的唯一出处 —— 页面上不做任何公式推导，因此这里
 * 算错一个数，看板上就会错一片，而且看起来"很合理"，不会报错。所以测试盯的
 * 不是好看的分支，而是**容易悄悄算错的那几条**：
 *   - clawed_back 不能被算成佣金支出（退款撤销的佣金平台从没付过）；
 *   - 除零必须返回 0，不能是 NaN（NaN 会渲染成 "NaN%" 或整块空白）；
 *   - 四个档位必须恒定出现（缺档位会让两张并排的表格行数不一致）；
 *   - 日期并集要补齐并排序，否则折线会把两个不相邻的日期画成相邻。
 */
import { describe, it, expect } from "vitest"
import {
  COMMISSION_STATUS_ORDER,
  FINANCE_PLAN_KEYS,
  avgOrderFen,
  buildFinanceDaily,
  commissionStatusLabel,
  formatFenAmount,
  netRevenueFen,
  platformIncomeFen,
  planBuckets,
  ratio,
  reduceCommissionRows,
} from "@/lib/finance"

describe("净收入与平台收入", () => {
  it("净收入 = 毛收入 − 退款", () => {
    expect(netRevenueFen(100_000, 20_000)).toBe(80_000)
  })

  it("没有退款时净收入等于毛收入", () => {
    expect(netRevenueFen(100_000, 0)).toBe(100_000)
  })

  it("退款大于毛收入（跨期退款的极端情况）如实为负，不做钳制", () => {
    // 本期没有新收入但退了上期的单，就是负的。钳到 0 会掩盖真实的现金流。
    expect(netRevenueFen(0, 5_000)).toBe(-5_000)
  })

  it("平台收入 = 净收入 − 佣金", () => {
    expect(platformIncomeFen(80_000, 30_000)).toBe(50_000)
  })

  it("平台收入可以为负（佣金率接近 1 且退款集中在某期）", () => {
    expect(platformIncomeFen(-1_000, 2_000)).toBe(-3_000)
  })
})

describe("ratio / avgOrderFen 的零除保护", () => {
  it("分母为 0 返回 0 而不是 NaN", () => {
    const r = ratio(5, 0)
    expect(r).toBe(0)
    expect(Number.isNaN(r)).toBe(false)
  })

  it("正常求比例", () => {
    expect(ratio(25, 200)).toBe(0.125)
  })

  it("订单数为 0 时客单价为 0", () => {
    expect(avgOrderFen(0, 0)).toBe(0)
    expect(Number.isNaN(avgOrderFen(100, 0))).toBe(false)
  })

  it("订单数为负（脏数据）也不产生负数客单价", () => {
    expect(avgOrderFen(100, -3)).toBe(0)
  })

  it("客单价按分计算后取整，避免出现 33.3333 元", () => {
    expect(avgOrderFen(10_000, 3)).toBe(3_333)
  })
})

describe("formatFenAmount", () => {
  it("分转元并保留两位小数", () => {
    expect(formatFenAmount(123_456)).toBe("1,234.56")
  })

  it("整数也补齐两位小数", () => {
    expect(formatFenAmount(100)).toBe("1.00")
  })

  it("0 显示 0.00 而不是空字符串", () => {
    expect(formatFenAmount(0)).toBe("0.00")
  })

  it("负数保留负号（退款跨期会出现负数）", () => {
    expect(formatFenAmount(-2_500)).toBe("-25.00")
  })
})

describe("reduceCommissionRows", () => {
  const rows = [
    { status: "available", commissionType: "first", fen: 60_000, n: 2 },
    { status: "cooling", commissionType: "first", fen: 20_000, n: 1 },
    { status: "clawed_back", commissionType: "first", fen: 10_000, n: 1 },
    { status: "withdrawn", commissionType: "renewal", fen: 5_000, n: 1 },
  ]

  it("clawed_back 不计入 accruedFen —— 退款撤销的佣金平台没付出去", () => {
    const r = reduceCommissionRows(rows)
    expect(r.accruedFen).toBe(85_000) // 60000 + 20000 + 5000，不含 10000
    expect(r.clawedBackFen).toBe(10_000)
  })

  it("首购与续费分开累计，且同样排除 clawed_back", () => {
    const r = reduceCommissionRows(rows)
    expect(r.firstFen).toBe(80_000) // 60000 + 20000
    expect(r.renewalFen).toBe(5_000)
  })

  it("按状态分桶，clawed_back 单独一桶且金额为正（方便单列展示）", () => {
    const r = reduceCommissionRows(rows)
    const clawed = r.byStatus.find((b) => b.status === "clawed_back")
    expect(clawed?.count).toBe(1)
    expect(clawed?.fen).toBe(10_000)
  })

  it("空输入不抛错，各合计为 0 且 byStatus 为空（不渲染空表行）", () => {
    const r = reduceCommissionRows([])
    expect(r.accruedFen).toBe(0)
    expect(r.clawedBackFen).toBe(0)
    expect(r.byStatus).toEqual([])
  })

  it("只出现 0 笔的已知状态被过滤掉，避免表格全是空行", () => {
    const r = reduceCommissionRows([
      { status: "available", commissionType: "first", fen: 0, n: 0 },
    ])
    expect(r.byStatus).toEqual([])
  })

  it("未知状态不丢数据，用原字符串兜底展示", () => {
    const r = reduceCommissionRows([
      { status: "frozen_legacy", commissionType: "first", fen: 1_000, n: 1 },
    ])
    expect(r.accruedFen).toBe(1_000)
    const bucket = r.byStatus.find((b) => b.status === "frozen_legacy")
    expect(bucket?.fen).toBe(1_000)
    expect(bucket?.label).toBe("frozen_legacy")
  })

  it("状态标签表覆盖 ORDER 里的每一项", () => {
    for (const status of COMMISSION_STATUS_ORDER) {
      expect(commissionStatusLabel(status)).not.toBe(status)
    }
  })
})

describe("planBuckets", () => {
  it("四个档位恒定出现，没有数据的档位补 0", () => {
    const buckets = planBuckets([{ plan: "monthly", count: 3, fen: 90_000 }])
    expect(buckets).toHaveLength(FINANCE_PLAN_KEYS.length)
    expect(buckets.map((b) => b.plan).sort()).toEqual([...FINANCE_PLAN_KEYS].sort())
    const quarterly = buckets.find((b) => b.plan === "quarterly")
    expect(quarterly?.count).toBe(0)
    expect(quarterly?.fen).toBe(0)
  })

  it("空输入也返回四个档位（订阅表不能因此变成空白）", () => {
    expect(planBuckets([])).toHaveLength(FINANCE_PLAN_KEYS.length)
  })

  it("按金额降序排列", () => {
    const buckets = planBuckets([
      { plan: "monthly", count: 1, fen: 30_000 },
      { plan: "yearly", count: 1, fen: 199_000 },
      { plan: "partner", count: 2, fen: 99_000 },
    ])
    expect(buckets[0].plan).toBe("yearly")
    expect(buckets[1].plan).toBe("partner")
  })

  it("金额相同时按笔数降序", () => {
    const buckets = planBuckets([
      { plan: "monthly", count: 2, fen: 0 },
      { plan: "quarterly", count: 5, fen: 0 },
    ])
    expect(buckets[0].plan).toBe("quarterly")
  })

  it("每行都带中文标签，不暴露 plan 原始 key", () => {
    for (const bucket of planBuckets([])) {
      expect(bucket.label).not.toBe("")
      expect(bucket.label).not.toBe(bucket.plan)
    }
  })
})

describe("buildFinanceDaily", () => {
  it("按日期并集合并，缺失的曲线补 0", () => {
    const daily = buildFinanceDaily({
      gross: [{ date: "2026-09-01", fen: 100_000 }],
      refunds: [{ date: "2026-09-02", fen: 10_000 }],
      commissions: [],
    })
    expect(daily.map((d) => d.date)).toEqual(["2026-09-01", "2026-09-02"])
    expect(daily[0]).toEqual({
      date: "2026-09-01",
      grossFen: 100_000,
      refundFen: 0,
      commissionFen: 0,
      platformFen: 100_000,
    })
    expect(daily[1].platformFen).toBe(-10_000) // 0 - 10000 - 0
  })

  it("当天平台收入 = 毛收入 − 退款 − 佣金", () => {
    const daily = buildFinanceDaily({
      gross: [{ date: "2026-09-01", fen: 100_000 }],
      refunds: [{ date: "2026-09-01", fen: 20_000 }],
      commissions: [{ date: "2026-09-01", fen: 30_000 }],
    })
    expect(daily[0].platformFen).toBe(50_000)
  })

  it("日期按字典序升序（YYYY-MM-DD 的字符串序即时间序）", () => {
    const daily = buildFinanceDaily({
      gross: [
        { date: "2026-09-03", fen: 1 },
        { date: "2026-09-01", fen: 1 },
      ],
      refunds: [],
      commissions: [],
    })
    expect(daily.map((d) => d.date)).toEqual(["2026-09-01", "2026-09-03"])
  })

  it("date 为 null 的行被跳过（SQL 里可能出现的空分组）", () => {
    const daily = buildFinanceDaily({
      gross: [{ date: null, fen: 999 }],
      refunds: [],
      commissions: [],
    })
    expect(daily).toEqual([])
  })

  it("空输入返回空数组（图表自己处理空态）", () => {
    expect(buildFinanceDaily({ gross: [], refunds: [], commissions: [] })).toEqual([])
  })

  it("同一天的多行金额相加", () => {
    const daily = buildFinanceDaily({
      gross: [
        { date: "2026-09-01", fen: 1_000 },
        { date: "2026-09-01", fen: 2_000 },
      ],
      refunds: [],
      commissions: [],
    })
    expect(daily).toHaveLength(1)
    expect(daily[0].grossFen).toBe(3_000)
  })
})
