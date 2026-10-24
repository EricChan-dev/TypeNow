import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  MAX_SPLIT_BILLS,
  TRANSFER_BILL_MAX_FEN,
  splitTransferAmounts,
  splitTransferPlan,
} from "@/lib/payout/split"
import {
  TRANSFER_SCENE_CASH_MARKETING,
  TRANSFER_SCENE_COMMISSION,
  buildAuthorizedTransferBody,
  buildTransferAuthBody,
  buildTransferBillBody,
  buildTransferSceneReport,
  newTransferAuthNo,
  newTransferOutBillNo,
  transferUserPerception,
} from "@/lib/wechat-pay"
import { aggregateTransferBills, hasInFlightBill, splitOutBillNo } from "@/lib/payout/split-state"

/**
 * 自动拆单 + 免确认授权的**纯逻辑**契约。
 *
 * 这一组守的是两件会直接变成资金事故的事：
 *   ① 拆单后各笔之和必须等于提现总额（少一分是欠用户，多一分是平台白送）；
 *   ② 场景与报备明细/收款感知必须成套（1000 只认活动名称/奖励说明，
 *      1005 只认岗位类型/报酬说明），传错微信直接拒单。
 */

const SCENE_ENV = "WECHAT_PAY_TRANSFER_SCENE"
const PREV_SCENE = process.env[SCENE_ENV]

beforeEach(() => {
  delete process.env[SCENE_ENV]
})

afterEach(() => {
  if (PREV_SCENE === undefined) delete process.env[SCENE_ENV]
  else process.env[SCENE_ENV] = PREV_SCENE
})

describe("splitTransferAmounts：按单笔上限拆单", () => {
  it("¥344.5 拆成 200 + 144.5（这就是现在提不出来的那笔）", () => {
    expect(splitTransferAmounts(34450, TRANSFER_BILL_MAX_FEN)).toEqual([20000, 14450])
  })

  it("恰好整数倍时不补零头", () => {
    expect(splitTransferAmounts(40000, 20000)).toEqual([20000, 20000])
  })

  it("不足单笔上限时只有一笔", () => {
    expect(splitTransferAmounts(10, 20000)).toEqual([10])
  })

  it("各笔之和恒等于总额（逐笔校验，防尾差）", () => {
    for (const total of [1, 19999, 20000, 20001, 34450, 199999, 200000]) {
      const parts = splitTransferAmounts(total, 20000)
      expect(parts.reduce((a, b) => a + b, 0)).toBe(total)
      expect(parts.every((p) => p > 0 && p <= 20000)).toBe(true)
    }
  })

  it("单笔上限是硬约束：每笔都不超过它", () => {
    for (const part of splitTransferAmounts(123456, 20000)) {
      expect(part).toBeLessThanOrEqual(TRANSFER_BILL_MAX_FEN)
    }
  })

  it("非法输入返回空数组（调用方必须当成「不能发」）", () => {
    expect(splitTransferAmounts(0, 20000)).toEqual([])
    expect(splitTransferAmounts(-100, 20000)).toEqual([])
    expect(splitTransferAmounts(100.5, 20000)).toEqual([])
    expect(splitTransferAmounts(1000, 0)).toEqual([])
  })
})

describe("splitTransferPlan：可发才放行", () => {
  it("¥2,000（单人单日上限）刚好拆 10 笔，允许", () => {
    const plan = splitTransferPlan(200000)
    expect(plan.ok).toBe(true)
    if (plan.ok) expect(plan.amounts.length).toBe(MAX_SPLIT_BILLS)
  })

  it("超过 10 笔直接拒绝 —— 拆开也发不完（单日额度先耗尽）", () => {
    const plan = splitTransferPlan(200100)
    expect(plan.ok).toBe(false)
    if (!plan.ok) expect(plan.error).toContain("超过单日可发")
  })

  it("0 元不给计划", () => {
    expect(splitTransferPlan(0).ok).toBe(false)
  })
})

describe("转账场景与报备明细必须成套", () => {
  it("1000 现金营销：活动名称 + 奖励说明 /「活动奖励」", () => {
    expect(buildTransferSceneReport(TRANSFER_SCENE_CASH_MARKETING, "推广佣金提现")).toEqual([
      { info_type: "活动名称", info_content: "TypeNow 推广合伙人" },
      { info_type: "奖励说明", info_content: "推广佣金提现" },
    ])
    expect(transferUserPerception(TRANSFER_SCENE_CASH_MARKETING)).toBe("活动奖励")
  })

  it("1005 佣金报酬：岗位类型 + 报酬说明 /「劳务报酬」", () => {
    expect(buildTransferSceneReport(TRANSFER_SCENE_COMMISSION, "推广佣金提现")).toEqual([
      { info_type: "岗位类型", info_content: "推广合伙人" },
      { info_type: "报酬说明", info_content: "推广佣金提现" },
    ])
    expect(transferUserPerception(TRANSFER_SCENE_COMMISSION)).toBe("劳务报酬")
  })

  it("报备明细的 info_content 截到 32 字符（微信硬限制）", () => {
    const long = "很长的备注".repeat(20)
    const [, second] = buildTransferSceneReport(TRANSFER_SCENE_COMMISSION, long)
    expect(second.info_content.length).toBe(32)
  })
})

describe("场景由 env 控制（报备通过后不用发版）", () => {
  const billParams = {
    appId: "wx123",
    outBillNo: "WDABC123",
    openid: "openid",
    amount: 20000,
    remark: "推广佣金提现",
    notifyUrl: "https://typenow.cn/api/wechat/transfer-notify",
  }

  it("默认仍是 1000（未报备 1005 前不能误发）", () => {
    const body = buildTransferBillBody(billParams)
    expect(body.transfer_scene_id).toBe("1000")
    expect(body.user_recv_perception).toBe("活动奖励")
  })

  it("设 WECHAT_PAY_TRANSFER_SCENE=1005 后整套参数一起切", () => {
    process.env[SCENE_ENV] = "1005"
    const body = buildTransferBillBody(billParams)
    expect(body.transfer_scene_id).toBe("1005")
    expect(body.user_recv_perception).toBe("劳务报酬")
    expect(body.transfer_scene_report_infos).toEqual([
      { info_type: "岗位类型", info_content: "推广合伙人" },
      { info_type: "报酬说明", info_content: "推广佣金提现" },
    ])
  })
})

describe("免确认授权与授权后转账的请求体", () => {
  it("授权申请带上场景、收款感知与授权回调地址", () => {
    process.env[SCENE_ENV] = "1005"
    const body = buildTransferAuthBody({
      appId: "wx123",
      outAuthorizationNo: "AUABC123",
      openid: "openid",
      userDisplayName: "喵学社合伙人",
      notifyUrl: "https://typenow.cn/api/wechat/auth-notify",
    })
    expect(body.transfer_scene_id).toBe("1005")
    expect(body.user_recv_perception).toBe("劳务报酬")
    expect(body.authorization_notify_url).toBe("https://typenow.cn/api/wechat/auth-notify")
    expect(body.out_authorization_no).toBe("AUABC123")
  })

  it("授权后转账不带 openid / notify_url，只带授权单号", () => {
    const body = buildAuthorizedTransferBody({
      appId: "wx123",
      outBillNo: "WDABC123",
      authorizationId: "AUTH202504101000123456789012",
      amount: 20000,
      remark: "推广佣金提现",
    })
    expect(body).not.toHaveProperty("openid")
    expect(body).not.toHaveProperty("notify_url")
    expect(body.authorization_id).toBe("AUTH202504101000123456789012")
    expect(body).not.toHaveProperty("out_authorization_no")
  })

  it("只有商户授权单号时也能建单（二选一）", () => {
    const body = buildAuthorizedTransferBody({
      appId: "wx123",
      outBillNo: "WDABC123",
      outAuthorizationNo: "AUABC123",
      amount: 14450,
      remark: "推广佣金提现",
    })
    expect(body.out_authorization_no).toBe("AUABC123")
    expect(body).not.toHaveProperty("authorization_id")
  })

  it("授权单号只含数字与大小写字母且 ≤32 位（微信硬要求）", () => {
    for (let i = 0; i < 20; i++) {
      expect(newTransferAuthNo()).toMatch(/^[A-Za-z0-9]{1,32}$/)
    }
  })
})

describe("aggregateTransferBills：拆单后的聚合判定", () => {
  const bill = (seq: number, amount: number, state: string) => ({
    seq,
    outBillNo: `WDXS${seq}`,
    amount,
    state,
  })

  it("全部 SUCCESS 才算 completed，且金额之和 = 提现总额", () => {
    const agg = aggregateTransferBills([bill(1, 20000, "SUCCESS"), bill(2, 14450, "SUCCESS")])
    expect(agg.kind).toBe("completed")
    expect(agg.paidFen).toBe(34450)
    expect(agg.openSeqs).toEqual([])
    expect(agg.failedSeqs).toEqual([])
  })

  it("有一笔终态失败 → needs_manual（部分到账绝不自动收尾）", () => {
    const agg = aggregateTransferBills([bill(1, 20000, "SUCCESS"), bill(2, 14450, "FAIL")])
    expect(agg.kind).toBe("needs_manual")
    expect(agg.paidFen).toBe(20000)
    expect(agg.failedSeqs).toEqual([2])
    expect(agg.failedFen).toBe(14450)
  })

  it("CANCELLED 与 FAIL 同等对待（都是终态失败）", () => {
    const agg = aggregateTransferBills([bill(1, 20000, "SUCCESS"), bill(2, 14450, "CANCELLED")])
    expect(agg.kind).toBe("needs_manual")
    expect(agg.failedSeqs).toEqual([2])
  })

  it("失败优先于未决：一笔失败 + 一笔在飞，仍然要人工", () => {
    const agg = aggregateTransferBills([bill(1, 20000, "FAIL"), bill(2, 14450, "PROCESSING")])
    expect(agg.kind).toBe("needs_manual")
    expect(agg.openSeqs).toEqual([2])
  })

  it("非终态一律 pending，交给查单/同单号重试", () => {
    const agg = aggregateTransferBills([bill(1, 20000, "PROCESSING"), bill(2, 14450, "ACCEPTED")])
    expect(agg.kind).toBe("pending")
    expect(agg.paidFen).toBe(0)
    expect(agg.openSeqs).toEqual([1, 2])
  })

  it("从未发出（state 为空/未知）也算未决", () => {
    const agg = aggregateTransferBills([bill(1, 20000, "SUCCESS"), bill(2, 14450, "")])
    expect(agg.kind).toBe("pending")
    expect(agg.openSeqs).toEqual([2])
  })

  it("openSeqs 按 seq 排序（重试顺序稳定）", () => {
    const agg = aggregateTransferBills([bill(3, 100, "ACCEPTED"), bill(1, 100, ""), bill(2, 100, "UNKNOWN")])
    expect(agg.openSeqs).toEqual([1, 2, 3])
  })
})

describe("splitOutBillNo：子单号合法且可从父单号溯源", () => {
  it("只含数字字母且 ≤32 位", () => {
    const parent = newTransferOutBillNo()
    const child = splitOutBillNo(parent, 2)
    expect(child).toMatch(/^[A-Za-z0-9]{1,32}$/)
    expect(child.endsWith("S02")).toBe(true)
    expect(child.startsWith(parent.slice(0, 8))).toBe(true)
  })

  it("超长父单号被截断后仍然合法（不会发出非法单号）", () => {
    const child = splitOutBillNo("W".repeat(40), 10)
    expect(child.length).toBeLessThanOrEqual(32)
    expect(child).toMatch(/^[A-Za-z0-9]+$/)
  })

  it("不同 seq 得到不同单号（唯一性）", () => {
    const parent = "WDABC123"
    const set = new Set([1, 2, 3, 4, 5].map((s) => splitOutBillNo(parent, s)))
    expect(set.size).toBe(5)
  })
})

describe("hasInFlightBill：区分「在飞」与「根本没发出去」", () => {
  const b = (state: string) => ({ seq: 1, outBillNo: "WDXS01", amount: 20000, state })

  it("state 为空 = 从未被受理 → 不算在飞（该原单号重试，不是查单）", () => {
    expect(hasInFlightBill([b("")])).toBe(false)
  })

  it("被微信受理但没到终态的都算在飞", () => {
    for (const state of ["ACCEPTED", "PROCESSING", "TRANSFERING", "UNKNOWN", "WAIT_USER_CONFIRM"]) {
      expect(hasInFlightBill([b(state)])).toBe(true)
    }
  })

  it("终态（SUCCESS / FAIL / CANCELLED）都不算在飞", () => {
    for (const state of ["SUCCESS", "FAIL", "CANCELLED"]) {
      expect(hasInFlightBill([b(state)])).toBe(false)
    }
  })

  it("混在一起时只要有一笔在飞就是 true", () => {
    expect(hasInFlightBill([b("SUCCESS"), b("")])).toBe(false)
    expect(hasInFlightBill([b("SUCCESS"), b("PROCESSING")])).toBe(true)
  })
})
