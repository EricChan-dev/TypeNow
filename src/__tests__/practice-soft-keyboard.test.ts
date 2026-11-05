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

  /** 键盘上沿再往上 gap、扣掉按钮自身高度 —— 就是"贴着键盘正上方"那一格。 */
  const keyboardTop = viewport.viewportBottom - SOFT_KB_CONFIRM_HEIGHT - SOFT_KB_CONFIRM_GAP

  it("默认贴着键盘上沿，而不是跟着输入行跑到屏幕中间", () => {
    // 用户反馈（2026-11）：「提交按钮太高太靠上了，要在键盘上方」。
    // 输入行在 600~650 时旧逻辑会放到 600-44-12=544，跟着输入行往上跑。
    expect(softKbConfirmTop({ ...viewport, anchorTop: 600, anchorBottom: 650 })).toBe(keyboardTop)
  })

  it("输入行被浏览器滚到屏幕顶部时，按钮仍留在键盘上沿", () => {
    // 真机最常见的错位：软键盘弹起后浏览器把输入行顶到可视区上沿附近，
    // 于是"输入行上方"等于屏幕顶部，按钮离键盘隔了大半屏。
    expect(softKbConfirmTop({ ...viewport, anchorTop: 40, anchorBottom: 90 })).toBe(keyboardTop)
  })

  it("键盘正上方会盖住输入行时，退到输入行上方（不挡住正在打的字）", () => {
    // 可视区 0~480（键盘占了下面），输入行 460~500 正好压在键盘上沿：
    // 键盘正上方那一格会和它重叠，此时宁可靠上，也不能盖住输入。
    const top = softKbConfirmTop({ viewportTop: 0, viewportBottom: 480, anchorTop: 460, anchorBottom: 500 })
    expect(top).toBe(460 - SOFT_KB_CONFIRM_HEIGHT - SOFT_KB_CONFIRM_GAP)
    expect(top).toBeLessThanOrEqual(480 - SOFT_KB_CONFIRM_HEIGHT - SOFT_KB_CONFIRM_GAP)
    expect(top).toBeGreaterThanOrEqual(SOFT_KB_CONFIRM_GAP)
  })

  it("永远不跑到负坐标、也不越过可视区下沿", () => {
    // 没量到输入行（0/0）时按键盘上沿放，不贴屏幕顶
    expect(softKbConfirmTop({ ...viewport, anchorTop: 0, anchorBottom: 0 })).toBe(keyboardTop)
    expect(softKbConfirmTop({ ...viewport, anchorTop: 5000, anchorBottom: 5000 })).toBe(keyboardTop)
    // 可视区比按钮还矮：贴在可视区上沿，不出现负坐标
    expect(
      softKbConfirmTop({ viewportTop: 0, viewportBottom: 40, anchorTop: 0, anchorBottom: 10 }),
    ).toBe(SOFT_KB_CONFIRM_GAP)
  })

  it("坐标拿不到（NaN）时退化为 0", () => {
    expect(softKbConfirmTop({ ...viewport, anchorTop: Number.NaN, anchorBottom: Number.NaN })).toBe(0)
  })
})
