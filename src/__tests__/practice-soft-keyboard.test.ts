import { describe, it, expect } from "vitest"
import {
  SOFT_KEYBOARD_MIN_INSET,
  shouldShowSoftKbConfirm,
  softKbConfirmBottom,
  softKeyboardInset,
} from "@/lib/practice-soft-keyboard"

/**
 * 软键盘上的「确认」按钮口径。
 *
 * 用户要求（2026-10-29）：pad/手机用软键盘时没有回车可按，要在软键盘弹出的
 * 时候、键盘右上方给一个"确认"，点了就提交。这几条用例锁住「什么时候有」
 * 和「贴在多高」，因为两者错了都是线上才发现的体验问题：
 *   · 太松 → 桌面或键盘没弹时也冒按钮；
 *   · 位置低了 → 按钮被键盘盖住，等于没有。
 */
describe("softKeyboardInset", () => {
  it("键盘弹起时 = innerHeight - 可视视口高 - 视口偏移", () => {
    expect(softKeyboardInset({ innerHeight: 800, visualViewportHeight: 500, visualViewportOffsetTop: 0 })).toBe(300)
  })

  it("视口被下推时也要减掉偏移（页面被顶起的场景）", () => {
    expect(softKeyboardInset({ innerHeight: 800, visualViewportHeight: 500, visualViewportOffsetTop: 40 })).toBe(260)
  })

  it("键盘没弹（可视视口等于窗口）时为 0", () => {
    expect(softKeyboardInset({ innerHeight: 800, visualViewportHeight: 800, visualViewportOffsetTop: 0 })).toBe(0)
  })

  it("负值 / 超过屏高 / 非数字都夹回合理区间", () => {
    expect(softKeyboardInset({ innerHeight: 800, visualViewportHeight: 900, visualViewportOffsetTop: 0 })).toBe(0)
    expect(softKeyboardInset({ innerHeight: 800, visualViewportHeight: 100, visualViewportOffsetTop: 1000 })).toBe(0)
    expect(softKeyboardInset({ innerHeight: 800, visualViewportHeight: Number.NaN, visualViewportOffsetTop: 0 })).toBe(0)
    expect(softKeyboardInset({ innerHeight: 800, visualViewportHeight: 0, visualViewportOffsetTop: 0 })).toBe(800)
  })
})

describe("shouldShowSoftKbConfirm", () => {
  const base = { touchPrimary: true, keyboardInset: 300, hasFocusedSlot: true, acceptingInput: true }

  it("触屏 + 键盘弹起 + 输入态 + 有聚焦格 → 显示", () => {
    expect(shouldShowSoftKbConfirm(base)).toBe(true)
  })

  it("桌面（细指针）不显示 —— 桌面有回车键", () => {
    expect(shouldShowSoftKbConfirm({ ...base, touchPrimary: false })).toBe(false)
  })

  it("键盘没弹（低于阈值）不显示 —— 避免视口抖动时闪出来", () => {
    expect(shouldShowSoftKbConfirm({ ...base, keyboardInset: SOFT_KEYBOARD_MIN_INSET - 1 })).toBe(false)
    expect(shouldShowSoftKbConfirm({ ...base, keyboardInset: SOFT_KEYBOARD_MIN_INSET })).toBe(true)
  })

  it("没聚焦格子 / 不在输入态（判题后、复习屏）不显示", () => {
    expect(shouldShowSoftKbConfirm({ ...base, hasFocusedSlot: false })).toBe(false)
    expect(shouldShowSoftKbConfirm({ ...base, acceptingInput: false })).toBe(false)
  })
})

describe("softKbConfirmBottom", () => {
  it("贴在键盘上沿再留 12px 间隙", () => {
    expect(softKbConfirmBottom(300)).toBe(312)
    expect(softKbConfirmBottom(300, 0)).toBe(300)
  })

  it("键盘高度异常时不产生负偏移（按钮不会掉到屏幕外）", () => {
    expect(softKbConfirmBottom(-50)).toBe(12)
  })
})
