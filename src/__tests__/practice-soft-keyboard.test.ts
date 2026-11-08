import { describe, it, expect } from "vitest"
import {
  SOFT_KB_CONFIRM_GAP,
  SOFT_KB_CONFIRM_HEIGHT,
  isAppleTouchDevice,
  isSoftKeyboardOpen,
  revealScrollDelta,
  shouldAutoFocusPracticeInput,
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

/**
 * iPad 软键盘遮挡修复（2026-11 用户反馈）：
 * iPad 上键盘弹出后页面没有整体上移，输入框被盖住；而每次输入又会出现
 * 100–200ms 的「上移后立刻回弹」。修复策略是「只补差额」——已经露出就不滚，
 * 所以下面把边界量清楚，避免多滚一像素导致反复抖动。
 */
describe("isAppleTouchDevice", () => {
  it("识别 iPad / iPhone 的原生 UA", () => {
    expect(
      isAppleTouchDevice({
        userAgent: "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15",
        platform: "iPad",
        maxTouchPoints: 5,
      }),
    ).toBe(true)
    expect(
      isAppleTouchDevice({
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)",
        platform: "iPhone",
        maxTouchPoints: 5,
      }),
    ).toBe(true)
  })

  it("iPadOS 13+ 的桌面 UA：MacIntel + 多点触控才算 iPad", () => {
    expect(
      isAppleTouchDevice({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        platform: "MacIntel",
        maxTouchPoints: 5,
      }),
    ).toBe(true)
    // 真 Mac 的触控板不是 touch point
    expect(
      isAppleTouchDevice({
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        platform: "MacIntel",
        maxTouchPoints: 0,
      }),
    ).toBe(false)
  })

  it("小米/安卓平板不误判（它们的上移本来就是对的）", () => {
    expect(
      isAppleTouchDevice({
        userAgent: "Mozilla/5.0 (Linux; Android 14; 23046RP50C) AppleWebKit/537.36",
        platform: "Linux armv8l",
        maxTouchPoints: 5,
      }),
    ).toBe(false)
  })
})

describe("revealScrollDelta", () => {
  const viewport = { viewportTop: 0, viewportBottom: 500 }

  it("输入框已经完整露出 → 不滚（这是去闪烁的关键）", () => {
    expect(revealScrollDelta({ ...viewport, rectTop: 380, rectBottom: 420 })).toBe(0)
    // 正好贴到留白边界也不算溢出
    expect(revealScrollDelta({ ...viewport, rectTop: 380, rectBottom: 484 })).toBe(0)
  })

  it("被键盘盖住 → 只补「底边 + 留白」超出可视区的那一段", () => {
    // 输入框 460~520，键盘上沿 500：需要上移 520+16-500=36
    expect(revealScrollDelta({ ...viewport, rectTop: 460, rectBottom: 520 })).toBe(36)
  })

  it("键盘把可视区压得很矮时也只补差额，不会按整屏高度滚", () => {
    const short = { viewportTop: 0, viewportBottom: 300 }
    expect(revealScrollDelta({ ...short, rectTop: 600, rectBottom: 650 })).toBe(366)
  })

  it("输入框跑到可视区上方（系统把页面平移了）→ 返回负值，滚回来", () => {
    expect(revealScrollDelta({ ...viewport, rectTop: 8, rectBottom: 48 })).toBe(-8)
  })

  it("坐标拿不到时退化为 0，不乱滚", () => {
    expect(
      revealScrollDelta({ viewportTop: 0, viewportBottom: 500, rectTop: Number.NaN, rectBottom: 0 }),
    ).toBe(0)
  })
})

/**
 * iPad 实体键盘的自动聚焦（2026-11 用户反馈）。
 *
 * 触屏原本一律不抢焦点，防的是程序化 focus 把软键盘抬起来；但接了实体键盘的
 * iPad 也被这条规则挡住，进下一句必须再点一下输入框。这里锁三件事：
 * 软键盘判定不把浏览器工具栏的几十 px 当键盘；桌面永远自动聚焦；触屏只在
 * 确认实体键盘时自动聚焦。
 */
describe("isSoftKeyboardOpen", () => {
  it("可视视口没有收缩 → 软键盘没开", () => {
    expect(isSoftKeyboardOpen({ innerHeight: 1024, visualViewportHeight: 1024 })).toBe(false)
  })

  it("可视视口收缩超过 120px → 软键盘已开", () => {
    expect(isSoftKeyboardOpen({ innerHeight: 1024, visualViewportHeight: 700 })).toBe(true)
    expect(isSoftKeyboardOpen({ innerHeight: 1024, visualViewportHeight: 900 })).toBe(true)
  })

  it("工具栏造成的 100px 左右的差不算键盘", () => {
    expect(isSoftKeyboardOpen({ innerHeight: 1024, visualViewportHeight: 920 })).toBe(false)
  })

  it("拿不到有效高度时不误判", () => {
    expect(isSoftKeyboardOpen({ innerHeight: 0, visualViewportHeight: 0 })).toBe(false)
    expect(
      isSoftKeyboardOpen({ innerHeight: Number.NaN, visualViewportHeight: 700 }),
    ).toBe(false)
  })
})

describe("shouldAutoFocusPracticeInput", () => {
  it("桌面（细指针）永远自动聚焦", () => {
    expect(
      shouldAutoFocusPracticeInput({ touchPrimary: false, hardwareKeyboard: false }),
    ).toBe(true)
  })

  it("触屏 + 屏幕键盘 → 不抢焦点（避免换句时突然弹键盘）", () => {
    expect(
      shouldAutoFocusPracticeInput({ touchPrimary: true, hardwareKeyboard: false }),
    ).toBe(false)
  })

  it("触屏 + 实体键盘 → 自动聚焦（iPad 接键盘时进下一句直接能打字）", () => {
    expect(
      shouldAutoFocusPracticeInput({ touchPrimary: true, hardwareKeyboard: true }),
    ).toBe(true)
  })
})
