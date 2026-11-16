/**
 * 练习页 2026-11 四件事的源码锁（用户 m02841 报的第 1/2/3/4 条）。
 *
 * 这个仓库的练习页测试走「源码断言」路线（vitest 是 node 环境，没有 jsdom），
 * 因为这几条都是**装配性**约束：写漏一个依赖、少一个 phase、少一层 CSS，
 * 单跑逻辑都过，只有真机上才看得出来。锁在源码层面成本最低。
 *
 *   1. 拆句重组 / 暂停恢复后光标必须自己回到输入框；
 *   2. 句图出现要有入场动画（且尊重 prefers-reduced-motion）；
 *   3. 软键盘弹起不许把页面顶上去；
 *   4. 课时完成音换成新版 3-5s 长音，且只放一次。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")
const PRACTICE = "src/components/home/learn/DictationPractice.tsx"
const TUNING = "src/app/home/learn/practice-ui-tuning.css"

describe("聚焦 · 拆句重组合并态", () => {
  const src = read(PRACTICE)

  it("聚焦凭证的 key 带上 fragmentPhase（合并态与 single 态的 f0 不能撞车）", () => {
    expect(src).toContain("`f${fragmentIndex}:${fragmentPhase}`")
    // 两条用同一口径的 effect 都要带上（聚焦 + 无可输入槽自动过）
    expect((src.match(/f\$\{fragmentIndex\}:\$\{fragmentPhase\}/g) ?? []).length).toBeGreaterThanOrEqual(2)
  })

  it("聚焦 effect 的依赖里必须有 fragmentPhase", () => {
    expect(src).toMatch(/\}, \[sentenceId, status, slots, inFragmentPractice, fragmentIndex, fragmentPhase, currentIndex\]\)/)
  })
})

describe("聚焦 · 暂停恢复", () => {
  const src = read(PRACTICE)

  it("有 wasPausedRef 闸门：只在 暂停→恢复 这一拍动手", () => {
    expect(src).toContain("wasPausedRef")
    expect(src).toContain("if (!wasPaused || paused) return")
  })

  it("恢复后抢回焦点，但仍用 preventScroll（键盘可以弹，页面不许滚）", () => {
    const block = src.slice(src.indexOf("if (!wasPaused || paused) return"), src.indexOf("if (!wasPaused || paused) return") + 900)
    // 2026-11-12 起聚焦收敛进 `@/lib/practice-focus`（rAF 重试 + 触屏手势）：
    // 恢复路径只走那个入口，`el.focus({ preventScroll: true })` 落在 helper 里。
    expect(block).toContain("focusPracticeInput(el)")
    expect(block).toContain("setFocusedSlot(preferred)")
    const helper = read("src/lib/practice-focus.ts")
    expect(helper).toContain("el.focus({ preventScroll: true })")
  })
})

describe("图片入场动画", () => {
  const css = read(TUNING)

  it("动画落在手写覆盖层（practice.css 是生成物，不能手改）", () => {
    expect(css).toContain("@keyframes practice-image-pop")
    expect(css).toMatch(/\.practice-shell \.full-sentence-image img/)
  })

  it("抖动带明显回弹（用户：「图片出现抖动一下」→「效果要更大一些」）", () => {
    expect(css).toContain("animation: practice-image-pop")
    expect(css).toMatch(/32% \{[\s\S]{0,80}scale\(1\.18\) rotate\(3\.2deg\)/)
    expect(css).toMatch(/0% \{[\s\S]{0,80}scale\(0\.62\) rotate\(-6deg\)/)
  })

  it("不靠 .has-image 驱动 —— 预取之后 onLoad 时机不稳，挂状态类会永远不触发", () => {
    expect(css).toContain(".practice-shell .full-sentence-image img,")
    expect(css).not.toMatch(/animation: practice-image-(enter|pop) 0\.\d+s[\s\S]{0,40}\n\}/)
  })

  it("系统开了「减少动态效果」时只淡入、不做位移缩放", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]{0,400}animation: none/)
  })

  it("不碰 practice.css（生成物）", () => {
    const generated = read("src/app/home/learn/practice.css")
    expect(generated).toContain("自动生成")
    expect(generated).not.toContain("practice-image-pop")
  })
})

describe("软键盘把输入框抬到键盘上方（iPad）", () => {
  const src = read(PRACTICE)

  it("iPad/iPhone 走按需 reveal，不再在 vv 滚动时无条件归零", () => {
    expect(src).toContain("isAppleTouchDevice")
    expect(src).toContain("revealScrollDelta")
    expect(src).toContain("revealFocusedInput")
    expect(src).toContain('vv.addEventListener("resize", onViewportChange)')
    expect(src).toContain('document.addEventListener("focusin", onFocusIn)')
  })

  it("安卓保留原来的窗口归零兜底（小米平板上移正常，不能改坏）", () => {
    expect(src).toContain("keepPageStill")
    expect(src).toContain('vv.addEventListener("scroll", keepPageStill)')
    // keepPageStill 必须出现在「非 iOS」分支里，且早于 iOS 的 reveal 逻辑。
    const nonIosBranch = src.indexOf("!isAppleTouchDevice")
    const keepPageStill = src.indexOf("keepPageStill")
    const reveal = src.indexOf("const revealFocusedInput")
    expect(nonIosBranch).toBeGreaterThan(-1)
    expect(keepPageStill).toBeGreaterThan(nonIosBranch)
    expect(reveal).toBeGreaterThan(keepPageStill)
  })
})

describe("课时完成音效", () => {
  const src = read(PRACTICE)
  const sfx = read("src/lib/sfx.ts")

  it("新版入口指向新资源，旧的两代音都还在（排错靠它们区分）", () => {
    expect(sfx).toContain("export function playLessonFinish")
    expect(sfx).toContain('playSoundFile("/sfx/lesson-finish.mp3"')
    expect(sfx).toContain('playSoundFile("/sfx/lesson-complete.mp3"')
    expect(fs.statSync(path.join(process.cwd(), "public/sfx/lesson-finish.mp3")).size).toBeGreaterThan(10_000)
  })

  it("练习页在完成态挂回来，且只放一次", () => {
    // 2026-11-12 音效迁移：练习页的播放入口是统一引擎的 playLessonCompleteSound
    // （`/sounds/finished.mp3`，5.1s），不再是 sfx.ts 的 playLessonFinish。
    // 那支卡林巴留在 lib 里，排错时靠「听到旧音 = 调用点没换干净」区分。
    expect(src).toContain("playLessonCompleteSound")
    expect(src).toContain("finishSfxPlayedRef")
    expect(src).toContain('if (status !== "complete" || finishSfxPlayedRef.current) return')
    // 长音资源必须真的是 3-5s 的新版，不能退回原来 2.3s 的旧 `finish`
    const sound = read("src/lib/practice-sound.ts")
    expect(sound).toContain('LESSON_COMPLETE_SRC = "/sounds/finished.mp3"')
    expect(fs.statSync(path.join(process.cwd(), "public/sounds/finished.mp3")).size).toBeGreaterThan(10_000)
  })

  it("延迟 650ms：不与最后一句的短音叠成一片糊音", () => {
    expect(src).toMatch(
      /window\.setTimeout\(\s*\(\) => playLessonCompleteSound\(0\.85, getSfxEnabledSnapshot\(\)\),\s*650,?\s*\)/,
    )
  })
})
