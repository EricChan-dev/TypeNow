/**
 * 练习页顶栏 / 底栏改版（2026-10）的源码契约：
 *   · 练习进度改成顶栏岛内的一条连续进度条（有轨道、渐变、最小可见宽度），
 *     不再是贴视口顶的 3px 分段细线；
 *   · 顶栏 / 底栏按钮统一成圆角 chip，下一句在主尺寸下带文字标签、窄屏收起；
 *   · 浅色主题也有对应覆盖（否则会掉回旧的黑条样式）。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

const practice = stripComments(read("src/components/home/learn/DictationPractice.tsx"))
const css = read("src/app/home/learn/practice.css")

describe("练习进度条", () => {
  it("顶栏渲染连续进度条（带 progressbar 语义）", () => {
    expect(practice).toContain('className="header-progress"')
    expect(practice).toContain('role="progressbar"')
    expect(practice).toContain("aria-valuenow={completedCount}")
    expect(practice).toContain("aria-valuemax={displayTotal}")
  })

  it("填充宽度按 完成数/整课总句数 计算，并给 1 句留最小可见宽度", () => {
    expect(practice).toMatch(/completedCount \/ displayTotal\) \* 100/)
    expect(practice).toMatch(/minWidth: completedCount > 0 \? 6 : 0/)
  })

  it("不再渲染贴视口顶的分段细线", () => {
    expect(practice).not.toContain('className="progress-bar-segmented"')
    expect(css).toMatch(/\.practice-shell \.progress-bar-segmented\s*\{[^}]*display:\s*none/)
  })

  it("进度条有轨道、渐变与过渡", () => {
    const block = css.slice(css.indexOf(".practice-shell .header-progress {"))
    expect(block).toContain("border-radius: 999px")
    expect(block).toContain("background: rgba(255, 255, 255, 0.07)")
    expect(css).toContain("linear-gradient(90deg, var(--neon-cyan, #00f0ff), #22c55e)")
    expect(css).toContain("transition: width 0.45s")
  })
})

describe("顶栏 / 底栏按钮风格", () => {
  it("顶栏变成悬浮圆角岛（左右留白 + 圆角 + 边框）", () => {
    // 只看改版区块（文件末尾），避免命中后面窄屏媒体查询里的覆盖
    const section = css.slice(css.indexOf("2026-10 顶栏 / 底栏改版"))
    expect(section).toMatch(/\.cyber-header \{[^}]*top: 8px;/)
    expect(section).toMatch(/\.cyber-header \{[^}]*left: 12px;/)
    expect(section).toMatch(/\.cyber-header \{[^}]*right: 12px;/)
    expect(section).toMatch(/\.cyber-header \{[^}]*border-radius: 16px;/)
  })

  it("底栏是胶囊 dock，播放键放大、下一句是带文字的绿色主按钮", () => {
    expect(css).toContain(".practice-shell .control-dock {")
    expect(css).toMatch(/border-radius: 20px/)
    expect(css).toContain("#nextBtn:has(.dock-label)")
    expect(css).toContain("border-radius: 16px")
  })

  it("下一句标签在主尺寸显示、窄屏隐藏", () => {
    expect(practice).toContain('className="dock-label"')
    expect(css).toMatch(/@media \(max-width: 720px\)[\s\S]*?\.practice-shell \.dock-label\s*\{\s*display:\s*none/)
  })

  it("浅色主题有独立覆盖（顶栏 / dock / 按钮）", () => {
    expect(css).toContain('.practice-shell[data-theme="light"] .header-progress')
    expect(css).toContain('.practice-shell[data-theme="light"] .control-dock')
    expect(css).toContain('.practice-shell[data-theme="light"] .dock-btn')
  })

  it("超窄屏收紧顶栏，避免 320px 横向溢出", () => {
    expect(css).toMatch(/@media \(max-width: 400px\)[\s\S]*?\.header-stats \.timer-display\s*\{\s*display:\s*none/)
  })
})

describe("顶栏单行：模式按钮重做（字体/图标/颜色）", () => {
  it("顶栏保持单行（不再有 display:contents 的两行拆盒）", () => {
    expect(css).not.toContain("display: contents;")
    expect(css).toMatch(/\.practice-shell \.cyber-header \{[^}]*height: 46px;/)
  })

  it("模式按钮：正文体 + 600 字重 + 青绿渐变底 + 亮青描边", () => {
    const sel = ".practice-shell .mode-switcher-scope .mode-dropdown-trigger {"
    const block = css.slice(css.indexOf(sel), css.indexOf(sel) + 900)
    expect(block).toContain("font-family: var(--font-body)")
    expect(block).toContain("font-weight: 600")
    expect(block).toContain("linear-gradient(135deg, rgba(0, 240, 255, 0.18)")
    expect(block).toContain("border: 1px solid rgba(0, 240, 255, 0.38)")
  })

  it("图标单独染青、尺寸 15px，菜单让出岛底", () => {
    expect(css).toMatch(/\.mode-dropdown-trigger \.mdt-icon \{[^}]*color: var\(--neon-cyan/)
    expect(css).toMatch(/\.mdt-icon svg \{[^}]*width: 15px;/)
    expect(css).toMatch(/\.mode-switcher-scope \.mode-dropdown-menu \{[^}]*top: calc\(100% \+ 10px\);/)
  })

  it("单行里统计仍用等宽数字，窄屏逐级收起标签", () => {
    expect(css).toContain("font-variant-numeric: tabular-nums")
    expect(css).toMatch(/@media \(max-width: 1180px\)[\s\S]*?\.stats-label\s*\{\s*display:\s*none/)
    expect(css).toMatch(/@media \(max-width: 720px\)[\s\S]*?\.counter-unit\s*\{\s*display:\s*none/)
  })

  it("浅色主题有对应覆盖", () => {
    expect(css).toContain('.practice-shell[data-theme="light"] .mode-switcher-scope .mode-dropdown-trigger')
  })
})
