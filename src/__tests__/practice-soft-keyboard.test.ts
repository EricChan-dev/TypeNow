import { describe, it, expect } from "vitest"
import {
  SOFT_KB_CONFIRM_GAP,
  SOFT_KB_CONFIRM_HEIGHT,
  shouldShowSoftKbConfirm,
  softKbConfirmTop,
} from "@/lib/practice-soft-keyboard"

/**
 * 软键盘上的「确认」按钮。
 *
 * 用户要求（2026-10-29）：pad/手机用软键盘时没有回车可按，要在键盘区域给一个
 * "确认"按钮提交。第一版用 `innerHeight - visualViewport.height` 算键盘高度当开关，
 * 真机上（安卓）可视视口没按预期缩，按钮压根没出现 —— 所以这几条用例锁住
 * 「判定不依赖键盘高度」和「位置锚定输入行、且不跑出屏幕」。
 */
describe("shouldShowSoftKbConfirm", () => {
  const base = { touchPrimary: true, hasFocusedSlot: true, acceptingInput: true }

  it("触屏 + 输入态 + 有聚焦格 → 显示（不看键盘高度）", () => {
    expect(shouldShowSoftKbConfirm(base)).toBe(true)
  })

  it("桌面（细指针）不显示 —— 桌面有回车键", () => {
    expect(shouldShowSoftKbConfirm({ ...base, touchPrimary: false })).toBe(false)
  })

  it("没有聚焦格（没点输入框）不显示", () => {
    expect(shouldShowSoftKbConfirm({ ...base, hasFocusedSlot: false })).toBe(false)
  })

  it("判题后 / 复习屏（不在输入态）不显示", () => {
    expect(shouldShowSoftKbConfirm({ ...base, acceptingInput: false })).toBe(false)
  })
})

describe("softKbConfirmTop", () => {
  const viewport = { viewportTop: 0, viewportBottom: 800 }

  it("默认贴在输入行上方 12px —— 一定在键盘之上", () => {
    expect(softKbConfirmTop({ ...viewport, anchorTop: 600, anchorBottom: 650 })).toBe(600 - SOFT_KB_CONFIRM_HEIGHT - SOFT_KB_CONFIRM_GAP)
  })

  it("键盘弹起、可视区变矮时，按钮随之被夹在可视区里", () => {
    const top = softKbConfirmTop({ viewportTop: 0, viewportBottom: 480, anchorTop: 460, anchorBottom: 500 })
    expect(top).toBeLessThanOrEqual(480 - SOFT_KB_CONFIRM_HEIGHT - SOFT_KB_CONFIRM_GAP)
    expect(top).toBeGreaterThanOrEqual(SOFT_KB_CONFIRM_GAP)
  })

  it("上方放不下（输入行贴着顶栏）时退回下方", () => {
    const top = softKbConfirmTop({ ...viewport, anchorTop: 40, anchorBottom: 90 })
    expect(top).toBe(90 + SOFT_KB_CONFIRM_GAP)
  })

  it("永远不跑到负坐标、也不越过可视区下沿", () => {
    expect(softKbConfirmTop({ ...viewport, anchorTop: 0, anchorBottom: 0 })).toBe(SOFT_KB_CONFIRM_GAP)
    expect(softKbConfirmTop({ ...viewport, anchorTop: 5000, anchorBottom: 5000 })).toBe(800 - SOFT_KB_CONFIRM_HEIGHT - SOFT_KB_CONFIRM_GAP)
  })

  it("坐标拿不到（NaN）时退化为 0", () => {
    expect(softKbConfirmTop({ ...viewport, anchorTop: Number.NaN, anchorBottom: Number.NaN })).toBe(0)
  })
})
