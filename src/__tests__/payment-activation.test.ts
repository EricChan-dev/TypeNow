/**
 * 支付成功后开通收尾的守门逻辑（src/lib/payment-activation.ts）。
 *
 * 这里防的是"钱已收、会员没开、且再没有任何路径能补开"的死单：
 * 激活失败必须把订单回退 pending（微信重试才能再推动它），回退本身失败也要
 * 吞掉异常并照样返回 rolled_back（回滚失败不能把原始失败变成更糟的状态）。
 * 邀请首购奖励是附加权益，发不出去只留日志、绝不拖垮支付回调。
 */
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/subscription", () => ({ activateSubscription: vi.fn() }))
vi.mock("@/lib/auth/invite", () => ({ awardInvitePurchase: vi.fn() }))

const h = vi.hoisted(() => ({
  /** 控制回退 UPDATE 的成败（模拟 db 挂掉） */
  rollbackOk: true,
  /** 捕获 .set() 的入参，断言回退写的是 pending */
  setArgs: [] as unknown[],
  /** 当前暴露的 db 值（测试可置 null 模拟"库未配置"） */
  dbValue: null as unknown,
}))

vi.mock("@/lib/db", () => ({
  // 用 getter 暴露：单个测试能把 db 换成 null，而不必重建模块图
  get db() {
    return h.dbValue
  },
}))

// 建立默认的可链式 update(...).set(...).where(...) 桩
h.dbValue = {
  update: vi.fn(() => ({
    set: vi.fn((args: unknown) => {
      h.setArgs.push(args)
      return {
        where: vi.fn(() =>
          h.rollbackOk ? Promise.resolve() : Promise.reject(new Error("db down"))
        ),
      }
    }),
  })),
}

import { db } from "@/lib/db"
import { activateSubscription } from "@/lib/subscription"
import { awardInvitePurchase } from "@/lib/auth/invite"
import { activatePaidOrderSafely, awardInvitePurchaseSafely } from "@/lib/payment-activation"
import type { PlanKey } from "@/lib/pricing"

const input = {
  userId: "u1",
  orderId: "o1",
  plan: "monthly" as PlanKey,
  amount: 100,
  logPrefix: "test",
}

beforeEach(() => {
  vi.clearAllMocks()
  h.rollbackOk = true
  h.setArgs.length = 0
  h.dbValue = {
    update: vi.fn(() => ({
      set: vi.fn((args: unknown) => {
        h.setArgs.push(args)
        return {
          where: vi.fn(() =>
            h.rollbackOk ? Promise.resolve() : Promise.reject(new Error("db down"))
          ),
        }
      }),
    })),
  }
})

describe("activatePaidOrderSafely", () => {
  it("激活成功 → activated，不触碰订单表", async () => {
    vi.mocked(activateSubscription).mockResolvedValueOnce(undefined)

    const outcome = await activatePaidOrderSafely(input)

    expect(outcome).toBe("activated")
    expect(vi.mocked(activateSubscription)).toHaveBeenCalledWith("u1", "monthly", "o1", 100)
    expect(db!.update).not.toHaveBeenCalled()
  })

  it("激活失败 → 订单回退 pending（微信重试才能再推动）并返回 rolled_back", async () => {
    vi.mocked(activateSubscription).mockRejectedValueOnce(new Error("boom"))

    const outcome = await activatePaidOrderSafely(input)

    expect(outcome).toBe("rolled_back")
    expect(db!.update).toHaveBeenCalledTimes(1)
    // 回退写的必须是 pending —— 留在 paid 就没有任何路径能补开
    expect(h.setArgs).toContainEqual({ status: "pending" })
  })

  it("回退也失败 → 吞掉异常仍返回 rolled_back（不把回滚失败炸回调用方）", async () => {
    vi.mocked(activateSubscription).mockRejectedValueOnce(new Error("boom"))
    h.rollbackOk = false

    const outcome = await activatePaidOrderSafely(input)

    expect(outcome).toBe("rolled_back")
  })

  it("db 未配置（null）→ 不崩溃，返回 rolled_back 并留 CRITICAL 日志", async () => {
    vi.mocked(activateSubscription).mockRejectedValueOnce(new Error("Database not configured"))
    h.dbValue = null
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    try {
      const outcome = await activatePaidOrderSafely(input)
      expect(outcome).toBe("rolled_back")
      expect(errSpy).toHaveBeenCalled()
    } finally {
      errSpy.mockRestore()
    }
  })
})

describe("awardInvitePurchaseSafely", () => {
  it("奖励发放成功 → 透传调用，不抛错", async () => {
    vi.mocked(awardInvitePurchase).mockResolvedValueOnce(undefined)

    await expect(awardInvitePurchaseSafely("u1", "monthly", "test")).resolves.toBeUndefined()
    expect(vi.mocked(awardInvitePurchase)).toHaveBeenCalledWith("u1", "monthly")
  })

  it("奖励发放失败 → 只留日志，绝不让整笔支付回调跟着失败", async () => {
    vi.mocked(awardInvitePurchase).mockRejectedValueOnce(new Error("award down"))
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    try {
      await expect(awardInvitePurchaseSafely("u1", "partner", "Notify")).resolves.toBeUndefined()
      expect(errSpy).toHaveBeenCalled()
    } finally {
      errSpy.mockRestore()
    }
  })
})
