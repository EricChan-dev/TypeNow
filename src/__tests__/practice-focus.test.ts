import { describe, it, expect } from "vitest"
import {
  FOCUS_RETRY_FRAMES,
  focusPracticeInput,
  focusPracticeInputOnGesture,
  isInteractiveTarget,
  isPinched,
} from "@/lib/practice-focus"

/**
 * 练习页聚焦工具的行为契约。
 *
 * 这些函数只在真实浏览器里有完整效果（rAF、pointerup、visualViewport），
 * node 环境下能测的是「不炸、边界判定正确」—— 而这恰好是最容易写错的地方：
 * 空元素、SSR、缩放阈值的边界。
 */

describe("isPinched", () => {
  it("scale 略大于 1 才算缩放（留 1% 容差，防抖动误判）", () => {
    expect(isPinched(1)).toBe(false)
    expect(isPinched(1.005)).toBe(false)
    expect(isPinched(1.01)).toBe(false)
    expect(isPinched(1.02)).toBe(true)
    expect(isPinched(2)).toBe(true)
  })

  it("非法值不当作缩放", () => {
    expect(isPinched(Number.NaN)).toBe(false)
    expect(isPinched(Number.POSITIVE_INFINITY)).toBe(false)
  })
})

describe("isInteractiveTarget", () => {
  it("node 环境（没有 Element）与空目标都安全返回 false", () => {
    expect(isInteractiveTarget(null)).toBe(false)
    expect(isInteractiveTarget({} as EventTarget)).toBe(false)
  })
})

describe("focusPracticeInput", () => {
  it("没有元素或没有 window 时返回可调用的取消函数，不抛异常", () => {
    const cancel = focusPracticeInput(null)
    expect(typeof cancel).toBe("function")
    expect(() => cancel()).not.toThrow()
  })

  it("重试帧数是有限的正数（无限重试会一直占着 rAF）", () => {
    expect(FOCUS_RETRY_FRAMES).toBeGreaterThan(0)
    expect(FOCUS_RETRY_FRAMES).toBeLessThanOrEqual(60)
  })
})

describe("focusPracticeInputOnGesture", () => {
  it("没有元素时同样安全", () => {
    const cancel = focusPracticeInputOnGesture(null)
    expect(typeof cancel).toBe("function")
    expect(() => cancel()).not.toThrow()
  })
})
