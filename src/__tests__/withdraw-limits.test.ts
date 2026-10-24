/**
 * 提现额度配置的默认值（2026-11「即日结」契约）。
 *
 * 为什么单独测这个：`autoApproveFen` 默认值从 0（全人工）改成「单笔上限」，
 * 是「当日可提、即日结」能成立的前提之一。它藏在 env 读取里，界面和路由都不会
 * 直接报错，一旦被改回 0，线上表现是「用户提交后一直停在审核中」——
 * 没有异常、没有告警，只有客诉。所以用测试把这个默认值钉住。
 */
import { describe, it, expect, afterEach } from "vitest"
import { withdrawLimits } from "@/lib/payout/config"

const PREV = process.env.WITHDRAW_AUTO_APPROVE_FEN

afterEach(() => {
  if (PREV === undefined) delete process.env.WITHDRAW_AUTO_APPROVE_FEN
  else process.env.WITHDRAW_AUTO_APPROVE_FEN = PREV
})

describe("提现额度默认值", () => {
  it("未配置时自动审核阈值 = 单笔上限（额度内全部自动审核）", () => {
    delete process.env.WITHDRAW_AUTO_APPROVE_FEN
    const limits = withdrawLimits()
    expect(limits.autoApproveFen).toBe(limits.maxFen)
  })

  it("显式设 0 可恢复逐笔人工审核（风控/对账时的退路）", () => {
    process.env.WITHDRAW_AUTO_APPROVE_FEN = "0"
    expect(withdrawLimits().autoApproveFen).toBe(0)
  })
})
