import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 练习页（DictationPractice）两条**用户直接提过**的行为契约。
 *
 * 这个组件有 4000+ 行、又依赖大量 DOM 行为（聚焦、输入槽、复习屏），
 * node 环境的 vitest 跑不起来，所以沿用仓库里既有的做法：用源码文本断言
 * 锁住最容易在后续重构里被悄悄改掉的两处。
 *
 * 背景（用户反馈原文）：
 *   1. 「进入页面没有默认把光标聚焦」
 *   2. 「练完一句默认显示单词视图而不是语法结构」
 */

const ROOT = process.cwd()
const FILE = "src/components/home/learn/DictationPractice.tsx"
const read = () => fs.readFileSync(path.join(ROOT, FILE), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("练习页：进入时自动聚焦第一个输入格", () => {
  const code = stripComments(read())

  it("有一个按「句子 id + 状态」触发的聚焦 effect", () => {
    // 依赖句子 id 而不是 slots：slots 每次输入都是新数组，
    // 放依赖里会在每个按键后重新聚焦、把光标从用户手里抢走
    expect(code).toMatch(/const sentenceId = sentence\?\.id \?\? null/)
    expect(code).toMatch(/useEffect\(\(\) => \{[\s\S]{0,400}sentenceId, status\]\)/)
  })

  it("聚焦前跳过只读槽，且只在输入态聚焦", () => {
    expect(code).toMatch(/status !== "input" \|\| !sentenceId/)
    expect(code).toMatch(/findIndex\(\(slot\) => !slot\.readonly\)/)
    expect(code).toMatch(/inputsRef\.current\[first\]/)
  })
})

describe("练习页：答案默认先显示单词视图（按句绑定）", () => {
  const code = stripComments(read())

  it("不再用一个全局布尔控制答案视图（那样切到结构后会一直停在结构）", () => {
    // 早期需求是「默认语法结构」，用 `useState(true)` 实现；
    // 2026-10 用户改口：「不管哪个模式，练习完都要默认先展示单词视图」——
    // 于是改成"只记哪一句被用户切到结构"，其余一律单词视图。
    expect(code).not.toContain("const [learningStructure, setLearningStructure] = useState")
    expect(code).toMatch(/const \[structureForSentence, setStructureForSentence\] = useState<string \| null>\(null\)/)
  })

  it("默认值 = 本句没有被标记成结构视图", () => {
    expect(code).toMatch(
      /const learningStructure = sentenceId !== null && structureForSentence === sentenceId/,
    )
  })

  it("换句后自动回单词视图（sid 对不上就派生为 false，无需在每条推进路径上重置）", () => {
    // 自动下一句 / K 键 / 底栏 / 裸 Enter 都走同一条渲染，派生值天然覆盖
    expect(code).toMatch(
      /setStructureForSentence\(\(cur\) => \(cur === sentenceId \? null : sentenceId\)\)/,
    )
  })

  it("切换按钮同时接在两个 ReviewScreen 调用点（听写/拼图 与 学习模式）", () => {
    // 用户说「不管哪个模式」，漏掉一个调用点就会出现"学习模式还停在结构视图"
    const uses = code.match(/onToggleLearningStructure=\{toggleLearningStructure\}/g) ?? []
    expect(uses).toHaveLength(2)
  })

  it("有结构数据才渲染切换按钮，结构化视图由 hasStructureData && learningStructure 决定", () => {
    expect(code).toMatch(/hasStructureData && learningStructure \?/)
  })

  it("没有结构数据时给一句说明，而不是什么都不渲染", () => {
    // 没有 sentence_structure 时就不该出现「查看语法结构」按钮，
    // 但也不能静默 —— 给一句「本句暂无语法解析」。
    expect(code).toContain("本句暂无语法解析")
    expect(code).toMatch(/!hasStructureData &&/)
  })
})

describe("复习屏：下一句提示要写出按键名", () => {
  const code = stripComments(read())

  it("徽标里既有 Enter 字样也有 ↵ 符号", () => {
    // 用户反馈：「下一句只显示 enter 标识，要显示【Enter+Enter 标识】」——
    // 光一个 ↵ 认不出是哪个键，所以键名必须和符号一起出现。
    const at = code.indexOf('className="nsp-enter-hint"')
    expect(at).toBeGreaterThan(-1)
    const hint = code.slice(at, at + 600)
    expect(hint).toContain("Enter")
    expect(hint).toContain("↵")
  })

  it("title / aria-label 都说明是「按 Enter 进入下一句」", () => {
    expect(code).toContain("按 Enter 进入下一句（已准备就绪）")
    expect(code).toContain('aria-label={nextSentence ? "按 Enter 进入下一句"')
  })

  it("下一句还没准备好时提示改为「暂不可跳转」，别让人以为按了没用是坏了", () => {
    expect(code).toContain("下一句数据准备中，暂不可跳转")
  })
})

describe("快捷键提示：默认不显示，按住 ⌘/Ctrl 才滑出", () => {
  const code = stripComments(read())

  it("`.active` 必须同时满足「开关开 + 没在录制 + 按住修饰键」", () => {
    // 用户反馈：「上方正中央显示的快捷键，不要默认显示，改成原来的逻辑」——
    // 原来就是按住 ⌘/Ctrl 才从顶部滑出（CSS 的 top:-120px → .active{top:0} 就是为它写的）。
    expect(code).toMatch(
      /shortcutOverlayEnabled && !shortcutModalOpen && shortcutModifierHeld \? " active" : ""/,
    )
  })

  it("按住置位、松手复位，并且 blur 兜底", () => {
    expect(code).toContain('key === "Meta" || key === "Control"')
    expect(code).toMatch(/const onBlur = \(\) => setShortcutModifierHeld\(false\)/)
    expect(code).toContain('window.addEventListener("blur", onBlur)')
  })

  it("设置里关掉后连按住也不出现（清态放在事件处理器里，不在 effect 里 setState）", () => {
    // `set-state-in-effect` 规则会拦同步 setState，所以复位写在 onChange 里
    expect(code).toMatch(/if \(!shortcutOverlayEnabled\) return/)
    expect(code).toMatch(/if \(!next\) setShortcutModifierHeld\(false\)/)
  })

  it("底部五个按钮悬停都能看到快捷键，且从 shortcuts 配置推导", () => {
    // 写死常量会在用户改键后自相矛盾（提示写着 ⌘+A、按 ⌘+A 没反应）
    expect(code).toContain('title={`上一句（${shortcutText("prevSent")}）`}')
    expect(code).toContain('title={`播放语音（${shortcutText("play")}）`}')
    expect(code).toContain("title={`显示答案（${answerShortcutKbd}）`}")
    expect(code).toContain('title={`收藏句子（${shortcutText("favorite")}）`}')
    expect(code).toContain('title={`下一句（${shortcutText("nextSent")}）`}')
  })

  it("设置项文案说明是「按住」而不是「常驻」", () => {
    expect(code).toContain("按住 ⌘（Windows / Linux 为 Ctrl）时在页面顶部滑出快捷键提示")
    expect(code).not.toContain("在页面顶部常驻显示快捷键提示浮层")
  })
})
