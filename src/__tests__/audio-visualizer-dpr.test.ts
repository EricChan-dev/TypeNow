/**
 * 底栏频谱条在 2 倍屏上「整体偏左」的回归测试。
 *
 * 根因：JSX 把画布写成 width={600} height={120}，在 dpr=2 时恰好等于
 * `CANVAS_W(300) * 2`。旧代码用「canvas.width !== 300 * dpr 才初始化」当判据，
 * 于是 2 倍屏上既不设 backing store 也不 scale —— 300×60 的图被画进 600×120
 * 位图的左上角，看起来就是贴在左半边、没有水平居中。
 *
 * 这里用假 canvas 直接验证「尺寸已正确时也必须 setTransform(dpr)」。
 */
import { describe, it, expect } from "vitest"
import { prepareCanvas } from "@/lib/audio-visualizer"

function fakeCanvas(width: number, height: number) {
  const calls: number[][] = []
  const canvas = {
    width,
    height,
    style: { width: "", height: "" },
    getContext: () => ({
      setTransform: (...args: number[]) => {
        calls.push(args)
      },
    }),
  }
  return { canvas, calls }
}

describe("prepareCanvas：按 dpr 对齐 backing store 与坐标系", () => {
  it("2 倍屏：尺寸恰好等于 300×dpr 时仍必须 setTransform(2)", () => {
    const { canvas, calls } = fakeCanvas(600, 120)
    prepareCanvas(canvas, 2)
    // 这条就是原 bug：尺寸相等就跳过了缩放，内容只占左上角
    expect(calls).toEqual([[2, 0, 0, 2, 0, 0]])
    expect(canvas.width).toBe(600)
    expect(canvas.height).toBe(120)
    expect(canvas.style.width).toBe("300px")
    expect(canvas.style.height).toBe("60px")
  })

  it("1 倍屏：把 JSX 的 600×120 收缩成 300×60 并应用单位变换", () => {
    const { canvas, calls } = fakeCanvas(600, 120)
    prepareCanvas(canvas, 1)
    expect(canvas.width).toBe(300)
    expect(canvas.height).toBe(60)
    expect(calls).toEqual([[1, 0, 0, 1, 0, 0]])
  })

  it("缩放系数变化（拖到外接屏）时重新应用，不会叠加", () => {
    const { canvas, calls } = fakeCanvas(300, 60)
    prepareCanvas(canvas, 1)
    prepareCanvas(canvas, 2)
    expect(canvas.width).toBe(600)
    expect(calls).toEqual([
      [1, 0, 0, 1, 0, 0],
      [2, 0, 0, 2, 0, 0],
    ])
  })
})
