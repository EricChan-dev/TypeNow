import { describe, it, expect, afterEach, vi } from "vitest"
import { shouldSkipAutoFullscreen } from "@/lib/practice-auto-fullscreen"

/**
 * 进入练习页是否自动全屏。
 *
 * 用户要求（2026-11，原话）：「练习页手机端进去不默认全屏」。
 * 这条要求的分量在于它**推翻了**之前"手机上尽力自动全屏"的设计 ——
 * 以前是"做不到才跳过"（iOS 没有 fullscreen API），现在是"能做到也不要"，
 * 所以判定必须放在能力判断**之前**：手机上即使浏览器支持全屏也得跳过。
 *
 * 桌面保持自动全屏，这里同时锁住"别把桌面一起关掉了"。
 */

/** 造一个最小可用的浏览器环境（单测跑在 node 环境，没有 document/window）。 */
function stubBrowserEnv(input: {
  coarse: boolean
  noHover: boolean
  fullscreenEnabled?: boolean
  /** 用户是否已经主动退出过全屏（sessionStorage 里的 opt-out 标记） */
  optedOut?: boolean
}) {
  const store = new Map<string, string>()
  if (input.optedOut) store.set("practice_auto_fullscreen_off", "1")

  const win = {
    matchMedia: (query: string) => ({
      matches:
        query === "(pointer: coarse)"
          ? input.coarse
          : query === "(hover: none)"
            ? input.noHover
            : false,
    }),
    sessionStorage: { getItem: (key: string) => store.get(key) ?? null },
  }
  // window.top === window.self：不在 iframe 里，否则会命中另一条跳过条件
  const withSelf = Object.assign(win, { top: win, self: win })

  vi.stubGlobal("window", withSelf)
  vi.stubGlobal("document", {
    fullscreenElement: null,
    fullscreenEnabled: input.fullscreenEnabled ?? true,
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("shouldSkipAutoFullscreen", () => {
  it("手机（粗指针 + 无悬停）：即使浏览器支持全屏也跳过 —— 用户明确不要", () => {
    stubBrowserEnv({ coarse: true, noHover: true, fullscreenEnabled: true })
    expect(shouldSkipAutoFullscreen()).toBe(true)
  })

  it("手机 + 浏览器不支持全屏：同样跳过", () => {
    stubBrowserEnv({ coarse: true, noHover: true, fullscreenEnabled: false })
    expect(shouldSkipAutoFullscreen()).toBe(true)
  })

  it("桌面：保持原有的自动全屏（不要被手机端的改动连带关掉）", () => {
    stubBrowserEnv({ coarse: false, noHover: false, fullscreenEnabled: true })
    expect(shouldSkipAutoFullscreen()).toBe(false)
  })

  it("触屏笔记本（粗指针但能悬停）算桌面 —— 只看粗指针会误判这类设备", () => {
    stubBrowserEnv({ coarse: true, noHover: false, fullscreenEnabled: true })
    expect(shouldSkipAutoFullscreen()).toBe(false)
  })

  it("桌面 + 用户已主动退出过：本次会话不再自动进（原行为不变）", () => {
    stubBrowserEnv({ coarse: false, noHover: false, fullscreenEnabled: true, optedOut: true })
    expect(shouldSkipAutoFullscreen()).toBe(true)
  })
})
