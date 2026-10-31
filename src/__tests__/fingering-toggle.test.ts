import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { loadFingeringEnabled } from "@/lib/practice-prefs"

const root = process.cwd()
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8")
/** 去掉注释再断言：反例断言会被文档注释里提到的类名误伤。 */
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")

describe("指法提示偏好", () => {
  it("按课时保存，存过值就以存储为准", () => {
    const prefs = read("src/lib/practice-prefs.ts")
    expect(prefs).toContain("export function loadFingeringEnabled(lessonId: string, fallback = true): boolean")
    expect(prefs).toContain("export function saveFingeringEnabled(lessonId: string, value: boolean): void")
    // 显式写过的 "off"/"on" 优先于任何默认值
    expect(prefs).toContain('if (raw === "off") return false')
    expect(prefs).toContain('if (raw === "on") return true')
  })

  it("没存过值时用调用方给的默认（PC 开、触屏关）", () => {
    // 单测跑在 node 环境，没有 window/localStorage → 走 catch 分支，
    // 正好用来验证「拿不到存储时返回 fallback」这个契约。
    expect(loadFingeringEnabled("lesson-x")).toBe(true)
    expect(loadFingeringEnabled("lesson-x", false)).toBe(false)
  })
})

describe("学习/听写指法键盘接线", () => {
  const source = read("src/components/home/learn/DictationPractice.tsx")

  it("听写挂内嵌键盘；学习模式恢复为原指法练习（可关键盘）", () => {
    // 听写：输入框下方挂 PracticeKeyboard（2026-11 起；它最早是 FingeringGuide
    // 的副本，用户随后拍板把默认外观换成它。FingeringGuide 组件与 `.fg-*`
    // 样式仍原样保留，只是练习页不再渲染）
    expect(source).toContain("<PracticeKeyboard")
    // 学习：2026-10-23 用户决定恢复原「指法练习」界面，并改名为学习模式
    expect(source).toContain("<FingeringPractice")
    expect(source).toContain("handleFingeringResult")
    // 键盘可见性由同一个开关控制：学习模式把 showKeyboard 传下去
    expect(source).toContain("showKeyboard={fingeringEnabled}")
  })

  it("开关是 switch，挂在进度条下方的 .header-meta 行尾", () => {
    const metaBlock = source.slice(source.indexOf('className="header-meta"'))
    const switchAt = metaBlock.indexOf('id="fingeringEnabledSwitch"')
    expect(switchAt).toBeGreaterThan(-1)
    // 必须在 .header-meta 之内（也就是进度条正下方那一层），而不是散落在别处。
    expect(metaBlock.slice(0, metaBlock.indexOf("</header>"))).toContain("header-meta-right")
    expect(source).toContain('role="switch"')
    expect(source).toContain("aria-checked={fingeringEnabled}")
    expect(source).toContain("saveFingeringEnabled")
  })

  it("开关只在学习 / 听写两种模式出现", () => {
    expect(source).toContain('(mode === "dictation" || mode === "learning") && (')
  })

  it("「更多设置」里不再留第二个指法开关", () => {
    expect(source).not.toContain('id="fingeringEnabledToggle"')
  })
})

describe("指法键盘复用原有实现，不另造一套", () => {
  const guide = read("src/components/home/learn/FingeringGuide.tsx")
  const css = read("src/app/home/learn/fingering-practice.css")

  it("沿用 FingeringPractice 的 .fg-* 结构与 hand.svg 姿势定位", () => {
    expect(guide).toContain("hand.svg")
    expect(guide).toContain("KEYBOARD_ROWS")
    expect(guide).toContain('className="fg-keyboard-area"')
    expect(guide).toContain('className="fg-keyboard"')
    expect(guide).toContain('className="fg-hands"')
    expect(guide).toContain("fg-key-active")
    expect(guide).toContain("fg-key-error")
    // 手位公式原样保留（缩放/偏移常量不能重算出别的值）
    expect(guide).toContain("HAND_SCALE_BASE = 1.3")
    expect(guide).toContain("HAND_EXTRA_SCALE_X = 1.24")
    expect(guide).toContain('querySelector<HTMLElement>(\'[data-key="A"]\')')
  })

  it("只搬键盘、不搬打字行，也不注册 window keydown", () => {
    const body = stripComments(guide)
    expect(body).not.toContain("fg-type-area")
    expect(body).not.toContain('addEventListener("keydown"')
    expect(body).not.toContain("onResult")
  })

  it("样式复用既有 .fg-* 规则，没有平行的 fingering-guide-key 家族", () => {
    expect(css).toContain(".practice-shell .fg-keyboard {")
    expect(css).toContain(".practice-shell .fg-key.fg-key-active")
    expect(css).not.toContain("fingering-guide-key")
    expect(css).not.toContain("fingering-guide-row")
  })

  it("开关样式与浅色主题都在覆盖层里", () => {
    const tuning = read("src/app/home/learn/practice-ui-tuning.css")
    expect(tuning).toContain(".practice-shell .header-fingering-switch")
    expect(tuning).toContain('.practice-shell .header-fingering-switch[data-on="true"]')
    expect(tuning).toContain('.practice-shell[data-theme="light"] .header-fingering-switch')
  })
})

describe("键盘只在输入态显示", () => {
  it("听写提交后进入复习屏，指法键盘要隐藏（不能一直挂着）", () => {
    const practice = read("src/components/home/learn/DictationPractice.tsx")
    const matches = practice.match(/fingeringEnabled && mode === "dictation" && status === "input"/g) ?? []
    // 只有一处渲染（键盘已从固定底栏搬进内容区，不再需要「预留高度 + footer」两份守卫）
    expect(matches.length).toBe(1)
    expect(practice).not.toMatch(/fingeringEnabled && mode === "dictation" &&\s*\(/)
  })

  it("指法键盘是**内容区**的一部分（跟着图片/输入槽一起滚，不挂在固定底栏里）", () => {
    const practice = read("src/components/home/learn/DictationPractice.tsx")
    const mainStart = practice.indexOf("<main")
    const mainEnd = practice.indexOf("</main>")
    const guide = practice.indexOf("<PracticeKeyboard")
    const footerStart = practice.indexOf('<footer className="cyber-footer">')
    expect(mainStart).toBeGreaterThan(-1)
    expect(mainEnd).toBeGreaterThan(mainStart)
    expect(guide).toBeGreaterThan(mainStart)
    expect(guide).toBeLessThan(mainEnd)
    // 底栏里只留频谱条 + 按钮：键盘不能再回到那里（否则高度不够时它不跟着滚）
    if (footerStart > -1) {
      const footerEnd = practice.indexOf("</footer>", footerStart)
      const inFooter = practice.slice(footerStart, footerEnd)
      expect(inFooter).not.toContain("<PracticeKeyboard")
    }
  })
})
