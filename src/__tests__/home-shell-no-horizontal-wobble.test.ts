import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 平板横向晃动（用户 2026-11-19 反馈 + 视频证据）的接线契约。
 *
 * ── 现象 ────────────────────────────────────────────────────────────────────
 * 视频里在 iPad 竖屏（约 1024px，内容区只有 ~774px）打开 /home/textbook，
 * 手指左右一滑整块内容平移，左侧固定侧边栏不动，右侧始终有一列被切掉。
 * 这说明**主区容器本身**变成了可横向滚动的容器，不是某个卡片自己在滚。
 *
 * ── 两个根因（都锁在这里）──────────────────────────────────────────────────
 * 1. `.ref-main` 只写了 `overflow-y: auto`。按 CSS 规范，单轴 auto 时另一轴的
 *    `visible` 会被计算成 `auto` —— 于是主区悄悄成了横向滚动容器，触屏上就能
 *    被拖动/橡皮筋回弹。必须显式 `overflow-x: hidden`（外加 `touch-action: pan-y`
 *    与 `overscroll-behavior-x: none`，把横向手势彻底摘掉）。
 *
 * 2. 课本页 `.maxWidth` 的"流体覆盖"选择器写错了一个层级：
 *    写成 `.textbook-sync-page .course-market .maxWidth`，但 `textbook-sync-page`
 *    与 `course-market` 是**同一个根元素**上的两个类，后代选择器永远匹配不到自己，
 *    于是覆盖整条失效，基础规则里的 `min-width: 1140px` 一直生效 ——
 *    1024px 屏上内容被强行撑到 1140px，正好多出那一截可以左右拖。
 *
 * 这两条都属于「删掉/改错一处就复发且没人看得出来」的类型，所以用源码文本断言
 * 盯着（node 环境跑不动真实布局，沿用仓库既有做法）。
 */

const ROOT = path.resolve(__dirname, "../..")

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8")
}

// 去掉 CSS 注释：注释里会写到被禁的写法本身（说明「这里原来是什么」），
// 不该算违规。
function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "")
}

/** 取某个选择器之后的第一对花括号里的声明块（够用即可，不做完整 CSS 解析）。 */
function block(css: string, selector: string): string {
  const at = css.indexOf(selector)
  expect(at, `找不到选择器 ${selector}`).toBeGreaterThan(-1)
  const open = css.indexOf("{", at)
  const close = css.indexOf("}", open)
  return css.slice(open + 1, close)
}

describe("home shell 主区不允许横向滚动", () => {
  const css = stripComments(read("src/app/home/home-shell.css"))

  it("ref-main 显式钉死横向溢出，不依赖单轴 auto 的计算值", () => {
    const rules = block(css, ".home-ref-shell .ref-main {")
    expect(rules).toMatch(/overflow-y:\s*auto/)
    expect(rules).toMatch(/overflow-x:\s*hidden/)
  })

  it("ref-main 关掉横向手势与橡皮筋回弹", () => {
    const rules = block(css, ".home-ref-shell .ref-main {")
    expect(rules).toMatch(/touch-action:\s*pan-y/)
    expect(rules).toMatch(/overscroll-behavior-x:\s*none/)
  })
})

describe("课本页 .maxWidth 在窄屏必须让位", () => {
  const css = stripComments(read("src/app/home/textbook/textbook-sync.css"))

  it("不再有写死的 min-width: 1140px", () => {
    expect(css).not.toMatch(/min-width:\s*1140px/)
  })

  it("流体覆盖选择器不能把两个同类写成父子（否则永不匹配）", () => {
    // 同一个根元素上的两个类，写成后代选择器是错的
    expect(css).not.toMatch(/\.textbook-sync-page\s+\.course-market\s+\.maxWidth/)
  })

  it("存在真正生效的流体覆盖：宽度 100% + min-width 放开", () => {
    const idx = css.indexOf(".textbook-sync-page .maxWidth {")
    expect(idx).toBeGreaterThan(-1)
    const all = [...css.matchAll(/\.textbook-sync-page \.maxWidth \{[^}]*\}/g)].map((m) => m[0])
    expect(all.length).toBeGreaterThanOrEqual(2)
    const fluid = all.find((r) => /width:\s*100%/.test(r) && /min-width:\s*unset/.test(r))
    expect(fluid, "缺少 width:100% + min-width:unset 的流体覆盖").toBeTruthy()
    // 而且必须排在基础规则之后（同特异性靠顺序取胜）
    expect(css.lastIndexOf(fluid as string)).toBeGreaterThan(css.indexOf(all[0]))
  })

  it("分页器允许换行，页码再多也不会撑出容器", () => {
    expect(block(css, ".textbook-sync-page .pages {")).toMatch(/flex-wrap:\s*wrap/)
  })
})
