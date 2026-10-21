/**
 * 练习页顶栏 / 底栏改版（2026-10）的源码契约：
 *   · 练习进度改成顶栏岛内的一条连续进度条（有轨道、渐变、最小可见宽度），
 *     不再是贴视口顶的 3px 分段细线；
 *   · 顶栏 / 底栏按钮统一成圆角 chip，下一句在主尺寸下带文字标签、窄屏收起；
 *   · 浅色主题也有对应覆盖（否则会掉回旧的黑条样式）。
 *
 * 2026-10 二次微调（practice-ui-tuning.css 覆盖层）：
 *   · 顶栏从单行岛改成三层：标题层(.header-top) / 进度条层(.header-progress) /
 *     进度数字+免费时长倒计时层(.header-meta)；
 *   · 底栏按钮从「悬停 tooltip 才显示快捷键」改成「文字 + 快捷键」常显；
 *   · practice.css 是生成物不能手改，以上全部走覆盖层，导入顺序有契约。
 *
 * 2026-11（用户反馈）：
 *   · 快捷键不再套键帽描边 —— .dock-kbd 降级为纯文字；
 *   · 五个动作按钮统一成同一套扁平样式（此前播放键带青色底且高 4px、
 *     下一句带绿色底、收藏键金色描边，看着不在一组）；
 *   · 窄屏不能再把 .dock-label 一起藏掉（按钮里早已没有图标）。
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

  it("窄屏：键位芯片收起、文字标签必须保留（基线里的 display:none 要被覆盖层压回）", () => {
    expect(practice).toContain('className="dock-label"')
    // 基线（图标时代）仍然藏着标签；覆盖层必须显式改回 inline，
    // 否则按钮里既没图标也没文字 —— 一排空方块。
    expect(css).toMatch(/@media \(max-width: 720px\)[\s\S]*?\.practice-shell \.dock-label\s*\{\s*display:\s*none/)
    const tuning = read("src/app/home/learn/practice-ui-tuning.css")
    expect(tuning).toMatch(/@media \(max-width: 720px\)[\s\S]*?\.practice-shell \.dock-label\s*\{\s*display:\s*inline/)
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

describe("顶栏基线：模式按钮重做（字体/图标/颜色；practice.css 生成物，单行布局已被 tuning 层改为三层）", () => {
  it("基线仍是单行岛（display:contents 两行拆盒不再回归；三层化由 tuning 覆盖层负责）", () => {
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

describe("三层顶栏 + 常显快捷键（practice-ui-tuning 覆盖层）", () => {
  const tuning = read("src/app/home/learn/practice-ui-tuning.css")
  const page = stripComments(read("src/app/home/learn/[courseId]/page.tsx"))

  it("JSX 有三层的三个层：标题层 / 进度层 / 数字+倒计时层", () => {
    expect(practice).toContain('className="header-top"')
    expect(practice).toContain('className="header-progress"')
    expect(practice).toContain('className="header-meta"')
    // 免费时长倒计时上移到第三层（exhausted 变体也要有）
    expect(practice).toContain("header-free-note")
    expect(practice).toContain("今日免费时长已用完")
  })

  it("顶栏改三层：tuning 覆盖层把单行岛改成列方向、高度自适应", () => {
    expect(tuning).toMatch(/\.practice-shell \.cyber-header \{[^}]*height: auto;/)
    expect(tuning).toMatch(/\.practice-shell \.cyber-header \{[^}]*flex-direction: column;/)
    // 进度条不再 position:absolute 贴岛底，独立成层
    expect(tuning).toMatch(/\.practice-shell \.header-progress \{[^}]*position: static;/)
  })

  it("底栏按钮带常显键位芯片 .dock-kbd（五个动作键全覆盖）", () => {
    expect(practice).toContain('className="dock-kbd"')
    // 快捷键文案从 shortcuts 实时推导（用户改键后芯片必须跟着变）
    expect(practice).toMatch(/dock-kbd">\{shortcutText\("prevSent"\)\}/)
    expect(practice).toMatch(/dock-kbd">\{playShortcutKbd\}/)
    expect(practice).toMatch(/dock-kbd">\{answerShortcutKbd\}/)
    expect(practice).toMatch(/dock-kbd">\{shortcutText\("favorite"\)\}/)
    expect(practice).toMatch(/dock-kbd">\{shortcutText\("nextSent"\)\}/)
  })

  it("触屏 / 窄屏自动收起键位芯片（触屏没有键盘，键位提示是噪音）", () => {
    expect(tuning).toMatch(/@media \(hover: none\) and \(pointer: coarse\)[\s\S]*?\.practice-shell \.dock-kbd\s*\{\s*display:\s*none/)
    expect(tuning).toMatch(/@media \(max-width: 720px\)[\s\S]*?\.practice-shell \.dock-kbd\s*\{\s*display:\s*none/)
  })

  it("顶栏变高后主内容 / 答案浮层 / 快捷键提示条同步下移（布局联动）", () => {
    expect(tuning).toMatch(/\.practice-shell \.cyber-main \{[^}]*padding-top: 108px;/)
    expect(tuning).toMatch(/\.practice-shell \.answer-reveal-panel \{[^}]*top: 106px !important;/)
    expect(tuning).toMatch(/\.practice-shell \.shortcut-overlay-bar\.active \{[^}]*top: 106px;/)
  })

  it("tuning 覆盖层有浅色主题覆盖（进度条轨底会被深色 base 盖掉，必须重申）", () => {
    expect(tuning).toContain('.practice-shell[data-theme="light"] .header-progress')
    expect(tuning).toContain('.practice-shell[data-theme="light"] .dock-kbd')
  })

  it("底栏扁平：键位提示是纯文字，五个动作按钮共用一套尺寸与配色", () => {
    const rule = (sel: string) => {
      const i = tuning.indexOf(sel)
      return i < 0 ? "" : tuning.slice(i, tuning.indexOf("}", i))
    }

    // .dock-kbd 不再有键帽描边/底色（用户点名的「不要再套一层 border」）
    const kbd = rule(".practice-shell .dock-kbd,")
    expect(kbd).toContain("border: none;")
    expect(kbd).toContain("background: none;")
    expect(kbd).not.toContain("border: 1px")

    // 按钮本体：无边框、无底色、统一高度；播放键不再单独放大（曾 min-width:54 / height:46）
    const btn = rule(".practice-shell .dock-btn,")
    expect(btn).toContain("border: none;")
    expect(btn).toContain("background: transparent;")
    expect(btn).toContain("height: 42px;")
    expect(tuning).not.toContain("min-width: 54px")
  })

  it("page.tsx 的导入顺序：tuning 覆盖层必须在 practice.css 之后", () => {
    const baseIdx = page.indexOf('import "../practice.css"')
    const tuningIdx = page.indexOf('import "../practice-ui-tuning.css"')
    expect(baseIdx).toBeGreaterThan(-1)
    expect(tuningIdx).toBeGreaterThan(baseIdx)
  })
})
