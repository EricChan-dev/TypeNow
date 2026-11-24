/**
 * 练习页软键盘稳定性（2026-11 用户明确要求）：
 *   「句子练习页，如果没有连接物理键盘，软键盘弹出后不要影响页面 —— 可以被遮挡，
 *   页面不要被软键盘影响布局，软键盘弹出后页面不要动。」
 *
 * 后续（2026-11，iPad 反馈）修正了「页面不要动」的解释：需要**按需**把正在输入
 * 的格子抬到键盘上方，而不是一味归零。三条约束：
 *   · 全局 viewport 声明 interactive-widget=resizes-visual（键盘只遮挡不挤压布局）；
 *   · 练习组件里所有 focus 一律 preventScroll（聚焦不许带着页面滚）；
 *   · visualViewport 外壳锁兜底旧内核；iPad 再额外做「只补差额」的 reveal，
 *     已经露出时完全不滚（否则就是用户看到的 100–200ms 上移/回弹闪烁）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("练习页软键盘稳定性", () => {
  it("根 viewport 显式声明 interactiveWidget=resizes-visual", () => {
    const src = read("src/app/layout.tsx")
    expect(src).toContain('interactiveWidget: "resizes-visual"')
  })

  it("练习组件里不允许有会触发自动滚动的裸 focus()", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).not.toMatch(/\.focus\(\)(?!\s*\{)/)
    expect(src).not.toMatch(/\.focus\(\);/)
    expect((src.match(/preventScroll/g) ?? []).length).toBeGreaterThanOrEqual(6)
  })

  it("旧版「聚焦后拉回顶部再下滚露出输入格」的代码已移除", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).not.toContain("rect.bottom > limit - 8")
  })

  it("visualViewport 外壳锁在场（旧内核 resize-content 的兜底）", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).toContain("window.visualViewport")
    expect(src).toContain('closest<HTMLElement>(".practice-shell")')
    expect(src).toContain("onVVResize")
  })

  it("iPad 走按需 reveal：已经露出就不滚，避免输入时上移/回弹闪烁", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).toContain("isAppleTouchDevice")
    expect(src).toContain("revealScrollDelta")
    expect(src).toContain("const revealFocusedInput")
    expect(src).toContain('vv.addEventListener("resize", onViewportChange)')
    // 首帧是 loading 屏，真正的外壳要等数据回来才挂上；必须在 reveal 内部读
    // shellRef，不能在 effect 挂载时缓存（否则永远是 null，滚动全部落空）。
    const revealAt = src.indexOf("const revealFocusedInput")
    expect(src.indexOf("const shell = shellRef.current", revealAt)).toBeGreaterThan(revealAt)
    // 练习页通常只有一屏高，必须补可滚空白，否则 scrollBy 会被夹住。
    expect(src).toContain("syncKeyboardScrollSpace")
    expect(src).toContain("--practice-kb-space")
    // iOS 分支（外壳取出之后、reveal 之前）不挂 vv scroll 归零 ——
    // 那会把系统刚做的 caret reveal 立刻拉回去。
    const iosBlock = src.slice(src.indexOf("const syncKeyboardScrollSpace"), revealAt)
    expect(iosBlock).not.toContain('addEventListener("scroll"')
    // 全组件只允许两个 vv scroll 监听，且用途都是白名单里的：
    // syncPinch（双指缩放期间锁滚动）/ keepPageStill（非 iOS 的窗口归零兜底）。
    // iOS 的 reveal 分支里再挂一个归零监听就会把 caret reveal 拉回去，
    // 所以这里钉「监听清单」而不是数个数 —— 数个数会被无关的新监听撞红。
    const scrollHandlers = src.match(/vv\.addEventListener\("scroll", \w+\)/g) ?? []
    expect(scrollHandlers).toEqual([
      'vv.addEventListener("scroll", syncPinch)',
      'vv.addEventListener("scroll", keepPageStill)',
    ])
  })

  it("滚动空白挂在 practice-shell 的 ::after 上", () => {
    const css = read("src/app/home/learn/practice-ui-tuning.css")
    expect(css).toContain(".practice-shell::after")
    expect(css).toContain("var(--practice-kb-space")
  })

  it("键盘收起后清掉底部占位，避免底栏下方留白条", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    // iOS 收起动画有时不发最后一帧 resize，必须延迟复核并主动清掉变量。
    expect(src).toContain("scheduleKeyboardHideCheck")
    expect(src).toContain('document.addEventListener("focusout", onFocusOut)')
    expect(src).toContain('shell.style.removeProperty("--practice-kb-space")')
    // 收起键盘偶尔连 resize 都不发；占位存在期间必须轻量轮询兜底。
    expect(src).toContain("ensureKeyboardSpacePoll")
    expect(src).toContain("setInterval")
    expect(src).toContain("450")
    expect(src).toContain("stopKeyboardSpacePoll")
    // 占位区本身也铺底色，兜住清理前的那一帧。
    const css = read("src/app/home/learn/practice-ui-tuning.css")
    expect(css).toContain("background: var(--bg-deep-space)")
  })

  it("换句归零的滚动保留（那是换句定位，不是键盘/聚焦行为）", () => {
    const src = read("src/components/home/learn/DictationPractice.tsx")
    expect(src).toContain("[sentenceId, status, inFragmentPractice, fragmentIndex]")
  })
})

/**
 * iPad 实体键盘的自动聚焦（2026-11 用户反馈）：
 * 「ipad实体键盘练习时，进入下一句没有自动聚焦」。
 *
 * 旧逻辑 `if (coarsePointerAtMount) return` 把所有触屏都挡掉了，接实体键盘的
 * iPad 也在内。现在改成按「这一轮输入是不是实体键盘」决定，屏幕键盘用户仍然
 * 不会在换句时被自动弹键盘。
 *
 * 2026-11 追加：iPad 进入课时 / 从完成屏点「继续下一课」（整页跳转）时，
 * 也要在第一句自动聚焦；下一课用一次性 sessionStorage 标记把意图带过跳转。
 */
describe("iPad 实体键盘自动聚焦", () => {
  const src = read("src/components/home/learn/DictationPractice.tsx")

  it("触屏是否抢焦点交给 shouldAutoFocusPracticeInput，不再 coarse 一刀切", () => {
    expect(src).toContain("hardwareKeyboardRef")
    expect(src).toContain("shouldAutoFocusPracticeInput")
    expect(src).not.toContain("if (coarsePointerAtMount) return")
  })

  it("实体键盘判定：软键盘未展开时收到 keydown，软键盘一展开就降级", () => {
    expect(src).toContain("isSoftKeyboardOpen")
    expect(src).toContain('window.addEventListener("keydown", onKeyDown, true)')
    expect(src).toContain("hardwareKeyboardRef.current = !softKeyboardOpen()")
    expect(src).toContain("if (softKeyboardOpen()) hardwareKeyboardRef.current = false")
    expect(src).toContain('vv?.addEventListener("resize", onViewportResize)')
  })

  it("iPad 进入课时或继续下一课，第一句也允许聚焦", () => {
    expect(src).toContain("NEXT_LESSON_AUTOFOCUS_KEY")
    expect(src).toContain("sessionStorage.setItem(NEXT_LESSON_AUTOFOCUS_KEY")
    expect(src).toContain("sessionStorage.removeItem(NEXT_LESSON_AUTOFOCUS_KEY)")
    expect(src).toContain("appleTouch &&")
    expect(src).toContain("(configuredHardwareInput || currentIndex === 0 || enteredNextLesson)")
  })
})
