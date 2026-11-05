import { describe, it, expect } from "vitest"
import {
  DESKTOP_NOTICE_STORAGE_KEY,
  PORTRAIT_MEDIA_QUERY,
  isTouchPrimaryDevice,
  orientationOf,
  parseDesktopNoticeDismissed,
  shouldShowDesktopNotice,
  deviceClassOf,
} from "@/lib/desktop-only"

/**
 * 这些用例锁定「PC 优先」这个决策的判定口径。
 *
 * 关键取舍：必须用「粗指针 且 无悬停」两个条件同时成立来判定触屏手机/平板。
 * 只看粗指针会把带触摸屏的笔记本也误判成手机——那些设备有物理键盘，
 * 打字体验完全正常，弹一个「请用电脑」的提示纯属打扰。
 */
describe("isTouchPrimaryDevice", () => {
  it("触屏手机/平板（粗指针且无悬停）判定为触屏为主", () => {
    expect(isTouchPrimaryDevice({ coarsePointer: true, noHover: true })).toBe(true)
  })

  it("带触摸屏的笔记本（粗指针但可悬停）不算触屏为主", () => {
    expect(isTouchPrimaryDevice({ coarsePointer: true, noHover: false })).toBe(false)
  })

  it("普通桌面（细指针且可悬停）不算触屏为主", () => {
    expect(isTouchPrimaryDevice({ coarsePointer: false, noHover: false })).toBe(false)
  })

  it("只有无悬停也不足以判定（可能是键盘操作的设备）", () => {
    expect(isTouchPrimaryDevice({ coarsePointer: false, noHover: true })).toBe(false)
  })
})

describe("deviceClassOf（埋点用的设备维度）", () => {
  it("与 isTouchPrimaryDevice 同源：粗指针且无悬停 = touch", () => {
    expect(deviceClassOf({ coarsePointer: true, noHover: true })).toBe("touch")
  })

  it("触屏笔记本、普通桌面都算 desktop", () => {
    expect(deviceClassOf({ coarsePointer: true, noHover: false })).toBe("desktop")
    expect(deviceClassOf({ coarsePointer: false, noHover: true })).toBe("desktop")
    expect(deviceClassOf({ coarsePointer: false, noHover: false })).toBe("desktop")
  })

  it("拿不到 matchMedia 时是 unknown，**不能**并进 desktop", () => {
    // 并进 desktop 会把未知混进分母，让"手机的转化率"被高估 ——
    // 而这个比率正是要用它来决策的东西。
    expect(deviceClassOf(null)).toBe("unknown")
  })
})

describe("parseDesktopNoticeDismissed", () => {
  it("读过存储标记时视为已关闭", () => {
    expect(parseDesktopNoticeDismissed("1")).toBe(true)
  })

  it("没有存储记录时视为未关闭", () => {
    expect(parseDesktopNoticeDismissed(null)).toBe(false)
  })

  it("存储里是别的值时不误判为已关闭", () => {
    expect(parseDesktopNoticeDismissed("0")).toBe(false)
    expect(parseDesktopNoticeDismissed("true")).toBe(false)
    expect(parseDesktopNoticeDismissed("")).toBe(false)
  })
})

describe("shouldShowDesktopNotice", () => {
  it("触屏且未关闭过提示时显示", () => {
    expect(shouldShowDesktopNotice({ touchPrimary: true, dismissed: false })).toBe(true)
  })

  it("用户关闭过之后不再显示，即使仍然在触屏设备上", () => {
    expect(shouldShowDesktopNotice({ touchPrimary: true, dismissed: true })).toBe(false)
  })

  it("桌面设备从不显示", () => {
    expect(shouldShowDesktopNotice({ touchPrimary: false, dismissed: false })).toBe(false)
    expect(shouldShowDesktopNotice({ touchPrimary: false, dismissed: true })).toBe(false)
  })
})

describe("DESKTOP_NOTICE_STORAGE_KEY", () => {
  it("是带命名空间的稳定字符串，避免与同源其他应用冲突", () => {
    expect(DESKTOP_NOTICE_STORAGE_KEY).toMatch(/^typenow\./)
  })
})

describe("orientationOf（埋点用的方向维度）", () => {
  it("竖屏与横屏分别落到两个值上", () => {
    expect(orientationOf(true)).toBe("portrait")
    expect(orientationOf(false)).toBe("landscape")
  })

  it("拿不到 matchMedia 时是 unknown，**不能**默认成 landscape", () => {
    // 默认成 landscape 会让竖屏手机混进横屏那一桶，把「竖屏转化率」的分母
    // 污染成「横屏 + 竖屏」，而这正是要用这个维度决策的东西。
    expect(orientationOf(null)).toBe("unknown")
  })

  it("与 device 是**正交**维度：同一台手机横竖屏切换时 device 不变", () => {
    // 若 orientation 混进 device，把手机转成横屏就会被判成「设备变了」，
    // 漏斗里凭空多出一段断裂。这里锁住两个维度互不依赖。
    expect(orientationOf(true)).not.toBe(deviceClassOf({ coarsePointer: true, noHover: true }))
    expect(orientationOf(false)).not.toBe(deviceClassOf({ coarsePointer: true, noHover: true }))
  })
})

describe("PORTRAIT_MEDIA_QUERY（提示与埋点的单一来源）", () => {
  it("锁定为竖屏查询串", () => {
    expect(PORTRAIT_MEDIA_QUERY).toBe("(orientation: portrait)")
  })
})
