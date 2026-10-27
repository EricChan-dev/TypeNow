/**
 * 练习页外壳「一屏高 + 自己滚」的契约（2026-11）。
 *
 * 用户反馈（原话）：「浏览器非全屏状态下，看不到底部按钮区，全屏状态下才看到……
 * 计算的一屏是当前屏幕的高度，而不是展示的高度」。
 *
 * 根因：practice.css 只给 `.practice-shell` 了 `min-height: 100dvh`，块级元素
 * 高度是内容驱动的 —— 内容比一屏高时外壳会跟着长到内容那么高（实测 1280×560
 * 窗口里 674px），`overflow-y: auto` 永远不触发；外框 `.home-ref-shell` 是
 * `height: 100dvh; overflow: hidden`，多出来的那 114px（正好是底栏）被裁掉，
 * 而页面上没有第二个滚动容器 —— 底栏既看不见也滚不到。窗口够高时一屏放得下，
 * 所以表现为「全屏才看得到」。
 *
 * 这个文件守两件事：
 *   1. 外壳必须有**确定高度**（= 可见视口，用 dvh 不用 vh）且 min-height 归零；
 *   2. 软键盘外壳锁要连 height 一起钉 —— 高度确定后，只钉 min-height 挡不住
 *      dvh 跟着布局视口缩，整页照样重排。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

/** 取出某个选择器的规则体（够用即可：本仓这两种文件里没有同名的嵌套块）。 */
function ruleBody(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) return ""
  const end = css.indexOf("}", start)
  return css.slice(start, end)
}

describe("练习页外壳：一屏高、自己滚", () => {
  const tuning = read("src/app/home/learn/practice-ui-tuning.css")

  it("外壳有确定高度（dvh，不是只给 min-height）", () => {
    const body = ruleBody(tuning, ".practice-shell")
    expect(body).toContain("height: 100dvh")
    // vh 兜底可以留，但不能**只有** min-height —— 那正是底栏够不到的根因
    expect(body).toContain("min-height: 0")
  })

  it("顶栏有让位遮罩：滚动时内容不会和顶栏文字叠影", () => {
    const body = ruleBody(tuning, ".practice-shell .cyber-header::before")
    expect(body).not.toBe("")
    // 落在顶栏层叠上下文里（顶栏 z-index:200）→ 只压内容、不压顶栏文字
    expect(body).toMatch(/z-index:\s*-1/)
    // 不吃点击：顶栏按钮照常可点
    expect(body).toMatch(/pointer-events:\s*none/)
    // 与页面同色 + 底边渐隐，静止时看不出来
    expect(body).toContain("var(--bg-deep-space)")
    expect(body).toMatch(/transparent 100%/)
  })

  it("软键盘外壳锁连 height 一起钉（只钉 minHeight 挡不住 dvh 缩）", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).toContain("shell.style.height = `${stable}px`")
    expect(src).toContain("shell.style.minHeight = `${stable}px`")
    // 收起键盘/卸载时必须两个一起清掉，否则高度被永久钉死
    expect(src).toContain('shell.style.height = ""')
    expect(src).toContain('shell.style.minHeight = ""')
  })
})
