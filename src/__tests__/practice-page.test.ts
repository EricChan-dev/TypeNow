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

  it("聚焦 effect 要等槽位就绪，并带「同一句只抢一次」的闸", () => {
    // 这里曾经只依赖 `[sentenceId, status]`，理由是「slots 每次输入都是新数组，
    // 放依赖里会在每个按键后重新聚焦、把光标从用户手里抢走」。那个理由本身
    // 成立，但代价是：槽位是另一个 effect 里 setSlots 写进来的，首屏聚焦先跑、
    // 槽位后到，`inputsRef` 还是空的 → focus() 静默落空；此后依赖不再变化，
    // 再也没有第二次机会。用户再次反馈「进入页面没有默认把光标聚焦」就是它。
    //
    // 现在两个诉求一起满足：依赖里带上 slots（槽位就绪即跑），再用
    // focusedKeyRef 保证「同一句 + 同一阶段只抢一次」——光标不会被拽回第一格。
    expect(code).toMatch(/const sentenceId = sentence\?\.id \?\? null/)
    // 依赖在 2026-10-24 扩到了拆句重组的两个状态（见 commit 13b0209），
    // 这里只锁「slots 必须在依赖里」，不再锁整个数组的字面量。
    expect(code).toMatch(/\[sentenceId, status, slots[,)\]]/)
    expect(code).toMatch(/focusedKeyRef\.current === key/)
  })

  it("聚焦前确认槽位属于本句（换句瞬间 slots 里还是上一句的）", () => {
    expect(code).toMatch(/slotsForRef\.current !== sentenceId/)
  })

  it("聚焦前跳过只读槽，且只在输入态聚焦", () => {
    expect(code).toMatch(/status !== "input" \|\| !sentenceId/)
    expect(code).toMatch(/findIndex\(\(slot\) => !slot\.readonly\)/)
    /*
      2026-11 代理框改造后，焦点不再给可见格子（`inputsRef.current[first]`），
      而是给那个 1×1 隐藏框（`proxyRef.current`），并把「第几格」写进
      `focusedSlotRef` / `focusedSlot`。断言的意图不变：**跳到第一个可输入槽**。
    */
    expect(code).toMatch(/const el = proxyRef\.current/)
    expect(code).toMatch(/focusedSlotRef\.current = first/)
    expect(code).toMatch(/setFocusedSlot\(first\)/)
  })
})

describe("练习页：答案默认显示语法结构（按句绑定，2026-11 反转）", () => {
  const code = stripComments(read())

  it("不再用一个全局布尔控制答案视图（那样切回单词后会一直停在单词）", () => {
    // 历史：最早是 `useState(true)` 全局布尔 → 2026-10 用户要「练完先看单词」，
    // 改成"只记哪一句被切到结构" → 2026-11 用户又改回来：「默认就显示语法结构，
    // 而不是单词视图」，于是这次记的是"哪一句被切回了单词"。
    expect(code).not.toContain("const [learningStructure, setLearningStructure] = useState")
    expect(code).toMatch(
      /const \[viewForSentence, setViewForSentence\] = useState<\{ sid: string; view: "word" \| "structure" \} \| null>\(null\)/,
    )
  })

  it("默认值 = 结构视图（只有本句被显式切回单词才为 false）", () => {
    expect(code).toMatch(/const structurePreferred = !\(/)
    expect(code).toMatch(/viewForSentence\?\.sid === sentenceId/)
    expect(code).toMatch(/viewForSentence\.view === "word"/)
  })

  it("切换按钮按句绑定：切回单词后换句会自动回到结构视图", () => {
    // 自动下一句 / K 键 / 底栏 / 裸 Enter 都走同一条渲染，派生值天然覆盖
    expect(code).toMatch(
      /setViewForSentence\(\{ sid: sentenceId, view: currentWord \? "structure" : "word" \}\)/,
    )
  })

  it("切换按钮接在 ReviewScreen（听写/拼图的复习屏）", () => {
    // 2026-10-23 起学习模式改为原来的指法练习（打字行 + 键盘），不再渲染
    // ReviewScreen，所以调用点从 2 处收敛为 1 处（复习屏）。
    const uses = code.match(/onToggleLearningStructure=\{toggleLearningStructure\}/g) ?? []
    expect(uses).toHaveLength(1)
    expect(code).toContain("structurePreferred={structurePreferred}")
  })

  it("有结构数据才显示结构视图（数据缺失的句子回落单词视图，不展示空壳）", () => {
    expect(code).toMatch(/const showStructure = hasStructureData && structurePreferred/)
    expect(code).toMatch(/\{showStructure \? \(/)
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
    // 文案是三元分支（nextSentence 整体缺失时换成「暂不可跳转」），
    // 所以断言落在字符串上，不锁 JSX 结构。
    expect(code).toContain("按 Enter 进入下一句（已准备就绪）")
    expect(code).toContain('"按 Enter 进入下一句"')
  })

  it("下一句还没准备好时提示改为「暂不可跳转」，别让人以为按了没用是坏了", () => {
    expect(code).toContain("下一句数据准备中，暂不可跳转")
  })
})

describe("练习页：输入框宽度跟着输入内容走（错误长词不被裁）", () => {
  const code = stripComments(read())

  it("每个槽有独立的实际宽度状态，并在换句/改字号时复位", () => {
    expect(code).toContain("const [slotWidths, setSlotWidths] = useState<number[]>([])")
    // 两处初始化（换句 effect / 个性化 effect）都必须同时设置基准宽与实际宽
    const resets = code.match(/setBaseWidths\(widths\)\s*\n\s*setSlotWidths\(widths\)/g) ?? []
    expect(resets.length).toBe(2)
  })

  it("输入变长时重算宽度（只涨不缩由 dynamicInputWidth 保证）", () => {
    expect(code).toMatch(/setSlotWidths\(\(prev\) => \{/)
    expect(code).toMatch(/dynamicInputWidth\(\s*value,/)
  })

  it("渲染时用的是实际宽度，没有退回固定基准宽", () => {
    expect(code).toMatch(/slotWidths\[i\] \?\? baseWidths\[i\]/)
    expect(code).not.toMatch(/style=\{\{ width: `\$\{baseWidths\[i\]/)
  })
})

describe("免费档：抬头分母是全量句数，完成路径全部收敛到时长付费墙", () => {
  const code = stripComments(read())

  it("抬头分母 = 全量下发的句数（内容不再截断，没有 trial 口径）", () => {
    // 曾经显示「1/5」：用户以为这门课只有 5 句，而课时列表明明写着 517。
    // 2026-10 起全员全量下发，分母就是 sentences.length。
    expect(code).toMatch(/const displayTotal = sentences\.length/)
    expect(code).toContain('id="totalCount">{displayTotal}')
    expect(code).not.toContain("trial?.total")
  })

  it("听写 / 自动下一句 / 学习 / 口语四条完成路径都收敛到 finishOrPaywall", () => {
    // 漏掉任何一条，换个模式就能绕过时长付费墙拿到完成页（那里还有下一课入口）。
    const calls = code.match(/finishOrPaywall\(\)/g) ?? []
    expect(calls.length).toBeGreaterThanOrEqual(4)
  })

  it("下一句预览不再有会员锁定分支（不存在「句起为会员内容」）", () => {
    // 试学截断退役后，预览只有「已准备就绪 / 数据准备中」两种真实状态。
    expect(code).not.toContain("句起为会员内容")
    expect(code).not.toContain("按 Enter 查看会员方案")
    expect(code).toContain("下一句数据准备中")
  })
})

describe("快捷键提示条已移除（2026-10-26 用户要求），底部按钮 title 是唯一提示", () => {
  const code = stripComments(read())

  it("按住 ⌘/Ctrl 滑出提示条的整条链路已删干净", () => {
    // 用户要求取消：底栏每个按钮本就带快捷键 title，顶部提示条是重复信息。
    // 连设置项一起撤 —— 留着一个什么都不控的「快捷键提示」开关只会让人困惑。
    expect(code).not.toContain("shortcutOverlayEnabled")
    expect(code).not.toContain("shortcutModifierHeld")
    expect(code).not.toContain("shortcut-overlay-bar")
    expect(code).not.toContain("loadShortcutOverlay")
    expect(code).not.toContain("saveShortcutOverlay")
  })

  it("底部五个按钮悬停都能看到快捷键，且从 shortcuts 配置推导（提示的唯一出处）", () => {
    // 写死常量会在用户改键后自相矛盾（提示写着 ⌘+A、按 ⌘+A 没反应）
    expect(code).toContain('title={`上一句（${shortcutText("prevSent")}）`}')
    expect(code).toContain('title={`播放语音（${shortcutText("play")}）`}')
    expect(code).toContain("title={`显示答案（${answerShortcutKbd}）`}")
    expect(code).toContain('title={`收藏句子（${shortcutText("favorite")}）`}')
    expect(code).toContain('title={`下一句（${shortcutText("nextSent")}）`}')
  })
})
