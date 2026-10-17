import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 口语评估的听觉反馈契约。
 *
 * 用户要求（原话）：「口语评估后也要有同样音效并原音也发音一次，不管评分如何
 * 要有小喇叭可以主动听原音」。这三点容易在后续重构里各丢一半 ——
 * 尤其是「不管评分如何」：按钮只要挪进评分区，就变成"低分看不到喇叭"了。
 *
 * 组件依赖麦克风与 AudioContext，node 环境跑不起来，沿用仓库里的
 * 源码文本断言（同 practice-page.test.ts / captcha-wiring.test.ts）。
 */

const ROOT = process.cwd()
const FILE = "src/components/home/learn/InlineSpeakingBar.tsx"
const read = () => fs.readFileSync(path.join(ROOT, FILE), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("口语评估完成后的听觉反馈", () => {
  const code = stripComments(read())

  it("评测成功即放完成音效（和答对整句同一个音）", () => {
    expect(code).toContain('import { playChime } from "@/lib/sfx"')
    // 在 setResult(data) 之后紧接着触发，不能只在一部分分支里
    expect(code).toMatch(/setPhase\("idle"\)[\s\S]{0,400}playChime\(\)/)
  })

  it("随后自动把原音播一遍（延迟一小段，别被琶音盖住）", () => {
    expect(code).toMatch(/replayTimerRef\.current = setTimeout\(\(\) => \{[\s\S]{0,200}globalSpeak\(text/)
  })

  it("延迟播原音的定时器会被 clearTimers 清掉（关了弹窗不该还出声）", () => {
    expect(code).toMatch(
      /if \(replayTimerRef\.current\) \{[\s\S]{0,120}clearTimeout\(replayTimerRef\.current\)/,
    )
  })

  it("音效开关沿用设置里的总开关（playChime 内部走 getCtx → isSfxEnabled）", () => {
    // 这里只锁"用的是 sfx 模块的 playChime"，不自己 new AudioContext
    expect(code).not.toMatch(/new AudioContext\(\)[\s\S]{0,80}createOscillator/)
  })
})

describe("原音小喇叭：不管评分如何都在", () => {
  const code = stripComments(read())

  it("按钮挂在句子那一行（评分区之外），所以未评分/低分都看得见", () => {
    const sentenceStart = code.indexOf('className="isp-sentence"')
    const resultStart = code.indexOf('className="isp-result-area"')
    const listenAt = code.indexOf('aria-label="听原音"')
    expect(sentenceStart).toBeGreaterThan(-1)
    expect(listenAt).toBeGreaterThan(sentenceStart)
    // 必须在评分区之前渲染 —— 评分区要出结果才显示
    expect(listenAt).toBeLessThan(resultStart)
  })

  it("点击即朗读原句，且不依赖 result 是否存在", () => {
    const btn = code.slice(code.indexOf('aria-label="听原音"') - 700, code.indexOf('aria-label="听原音"') + 200)
    expect(btn).toMatch(/globalSpeak\(text/)
    expect(btn).not.toContain("result")
  })
})

describe("录音中可以用 Space 或 Enter 停止", () => {
  const code = stripComments(read())

  it("录音中的提示把两条键都写出来（只写空格，用户按 Enter 会以为没反应）", () => {
    const recordingMsg = code.slice(code.indexOf("正在聆听…"), code.indexOf("正在聆听…") + 320)
    expect(recordingMsg).toContain("<Kbd>Space</Kbd>")
    expect(recordingMsg).toContain("<Kbd>Enter</Kbd>")
    expect(recordingMsg).toContain("停止")
  })

  it("keydown 挂在捕获阶段，才能拦在父层「裸 Enter 推进下一句」之前", () => {
    // 复习屏有一条 document 冒泡监听：裸 Enter → 下一句。
    // 同节点两个监听无法互相 stop，只能靠捕获阶段先跑。
    expect(code).toContain('document.addEventListener("keydown", onKeyDown, true)')
    expect(code).toContain('document.removeEventListener("keydown", onKeyDown, true)')
  })

  it("录音中按 Enter 停止并阻断冒泡（否则停下来顺手跳了下一句）", () => {
    const enterBranch = code.slice(
      code.indexOf('if (phase === "recording" && e.key === "Enter")'),
      code.indexOf('if (phase === "recording" && e.key === "Enter")') + 240,
    )
    expect(enterBranch).toContain("preventDefault()")
    expect(enterBranch).toContain("stopPropagation()")
    expect(enterBranch).toContain("toggle()")
  })

  it("只在录音态拦 Enter —— 结果屏的 Enter 仍要能推进下一句", () => {
    // 只看 document 那条 keydown（触发器自己是 div 上的 onKeyDown，另一回事）
    const handler = code.slice(code.indexOf("const onKeyDown = (e: KeyboardEvent)"), code.indexOf("const onKeyUp ="))
    // 消费 Enter 的地方必须带 phase 判断，不能裸拦 —— 否则结果屏的
    // 「按 Enter 下一句」会被弹窗吞掉
    expect(handler).toContain('phase === "recording" && e.key === "Enter"')
    expect(handler).not.toMatch(/^\s*if \(e\.key === "Enter"\)/m)
    expect(handler).not.toMatch(/^\s*if \(e\.key === "Enter" \|\|/m)
  })

  it("effect 依赖含 phase（漏了就会闭包住旧的 idle，录音中按 Enter 没反应）", () => {
    expect(code).toMatch(/document\.removeEventListener\("keyup", onKeyUp\)[\s\S]{0,120}\}, \[open, close, toggle, phase\]\)/)
  })
})

describe("复习屏：按空格开始跟读（整页范围）", () => {
  const code = stripComments(read())

  it("除了弹窗内那条，还有一条 document 级 Space 监听 —— bar 没焦点时也能开", () => {
    // 用户报的 bug：「提示点击或按空格键，但按空格键并没有开始口语评估」。
    // 原因是空格原来只挂在那条 div[role=button][tabIndex=0] 自己的 onKeyDown 上，
    // 练完一句后焦点在 body 上，没人接这个键。
    const adds = code.match(/document\.addEventListener\("keydown", onKeyDown/g) ?? []
    expect(adds.length).toBeGreaterThanOrEqual(2)
    expect(code).toMatch(/if \(e\.code !== "Space" \|\| e\.repeat\) return[\s\S]{0,1500}openModal\(\)/)
  })

  it("弹窗已开时不挂这条全局监听（否则和弹窗自己的空格开关打架）", () => {
    // 两条 effect 的守卫正好相反：弹窗内那条 `if (!open) return`，
    // 整页那条 `if (open) return`。两者同时生效就会出现「一次空格开一次关」。
    expect(code).toContain("if (!open) return")
    expect(code).toContain("if (open) return")
    expect(code).toContain("}, [open, openModal])")
  })

  it("不抢别人的键：输入框、可交互元素、那条 bar 自己、任何浮层都放行", () => {
    expect(code).toContain('tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT"')
    expect(code).toContain("INTERACTIVE")
    expect(code).toContain('target?.closest?.("#inlineSpeakingBar")')
    expect(code).toContain(".word-detail-card.show")
    expect(code).toContain(".word-detail-modal-overlay.show")
    expect(code).toContain(".answer-reveal-panel.show")
  })

  it("拦下空格时阻止页面滚动", () => {
    expect(code).toMatch(/e\.preventDefault\(\)\s*\n\s*openModal\(\)/)
  })
})

describe("口语弹窗：Esc 退出", () => {
  const code = stripComments(read())

  it("Esc 在捕获阶段关掉弹窗，并把事件收住（别顺手关掉底下的答案浮层）", () => {
    expect(code).toMatch(
      /if \(e\.key === "Escape"\) \{\s*\n\s*e\.preventDefault\(\)\s*\n\s*e\.stopPropagation\(\)\s*\n\s*close\(\)/,
    )
  })
})
