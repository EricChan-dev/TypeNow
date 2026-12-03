import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 练习页（`DictationPractice`）两条用户要求，用源码断言锁住 ——
 * vitest 是 node 环境、没有 jsdom，渲染顺序与 effect 依赖都只能在源码层面验。
 *
 *   1. 指法键盘要在**输入框下方**。视线路径应是「中文提示 → 正在打的词 →
 *      该按哪个键」；键盘压在输入框上方时，每打一个词视线都要往回跳一次。
 *   2. 进入页面要**自动聚焦**第一个输入框，不必先点一下。
 *
 * 第 2 条曾经是真 bug，不是「没写」：聚焦 effect 当时只依赖
 * `[sentenceId, status]`，而槽位是另一个 effect 里 `setSlots` 写进去的 ——
 * 首屏时聚焦先跑、槽位后到，`inputsRef` 还是空的，focus() 落空；此后依赖
 * 不再变化，再也没有第二次机会。所以这里断言的是「槽位就绪 + 属于本句」
 * 这两道闸，而不是简单断言存在一个 focus() 调用。
 */

const SRC = fs.readFileSync(
  path.join(process.cwd(), "src/components/home/learn/DictationPractice.tsx"),
  "utf8"
)

describe("练习页 · 键盘在输入框下方", () => {
  it("听写分支的键盘渲染在 #inputContainer 之后", () => {
    const inputIdx = SRC.lastIndexOf('id="inputContainer"')
    // 2026-11 起听写分支渲染的是 PracticeKeyboard（原 FingeringGuide 的副本，
    // 用户要求把默认外观换成它）。位置约束不变：必须在输入框下方。
    const kbIdx = SRC.lastIndexOf("<PracticeKeyboard")
    expect(inputIdx).toBeGreaterThan(-1)
    expect(kbIdx).toBeGreaterThan(inputIdx)
  })

  it("键盘只服务听写模式（学习/拼图/口语的填充物里不塞键盘）", () => {
    expect(SRC).toContain('fingeringEnabled && mode === "dictation"')
  })
})

describe("练习页 · 进入页面自动聚焦", () => {
  it("聚焦前确认槽位属于本句，否则会聚焦到上一句残留的节点", () => {
    expect(SRC).toContain("slotsForRef.current !== sentenceId")
    expect(SRC).toContain("slotsForRef.current = sentence.id")
  })

  it("聚焦 effect 依赖 slots —— 少了它槽位后到时不会重跑", () => {
    // 2026-10-24：HEAD 把依赖扩到了拆句重组的两个状态（见 commit 13b0209：
    // 「拆句重组聚焦、更多设置关闭…」）。切到片段模式时槽位会被整体替换，
    // 不带这两个依赖就不会重新聚焦。断言放宽成"以这几个键开头"，
    // 既锁住 slots 必须在，也不再因为多一个依赖就报红。
    expect(SRC).toMatch(/\}, \[sentenceId, status, slots[,)\]]/)
  })

  it("同一句同一阶段只抢一次焦点，不会每敲一个字符把光标拽回第一格", () => {
    expect(SRC).toContain("focusedKeyRef.current === key")
    expect(SRC).toContain("focusedKeyRef.current = key")
  })

  it("换句必须确认当前焦点正是新句目标格，不能把旧句末格算作已就位", () => {
    expect(SRC).toContain("alreadyHere")
    expect(SRC.includes("const alreadyHere = document.activeElement === el")).toBe(true)
  })
})
