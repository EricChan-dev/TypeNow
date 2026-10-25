import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { buildSlotHints, dictationTokens, isAutoFilledToken } from "@/lib/dictation-tokens"

/**
 * 拆句重组里「整段都是人名」的片段必须能自动过去。
 *
 * 线上实测（6000 句随机抽样，真实片段序列 15,970 个）有 195 个片段整段都是
 * 人名预设槽：`Li Wei.`、`Liu Jia`、`, Lingling`、`Kangkang :` —— 用户既没有
 * 可输入的槽位，也触发不了空格/回车提交，整页卡死在这一段。
 *
 * 这是装配性缺口（组件与数据形状的交互），Node 侧只能锁两件事：
 *   1. 数据里确实存在这种片段（判定口径不能悄悄失效）；
 *   2. 组件里确实有「没有可输入槽就自动过」的分支。
 */
const words = [
  { english: "Li Wei", pos: "人名" },
  { english: "Lingling", pos: "人名" },
  { english: "is", pos: "动词" },
] as never

describe("整段是人名的片段", () => {
  it("确实会被判成「没有可输入的槽」", () => {
    for (const text of ["Li Wei.", "Lingling", ", Lingling"]) {
      const toks = dictationTokens(text)
      const hints = buildSlotHints(text, words)
      const editable = toks.filter(
        (t, i) => !(hints[i]?.isName === true || isAutoFilledToken(t)),
      )
      expect(editable, text).toHaveLength(0)
    }
  })

  it("混进一个普通词就不是全预设了（口径不能过宽）", () => {
    const text = "Lingling is"
    const toks = dictationTokens(text)
    const hints = buildSlotHints(text, words)
    const editable = toks.filter(
      (t, i) => !(hints[i]?.isName === true || isAutoFilledToken(t)),
    )
    expect(editable).toEqual(["is"])
  })
})

describe("组件的兜底分支", () => {
  const SRC = readFileSync(
    join(process.cwd(), "src/components/home/learn/DictationPractice.tsx"),
    "utf8",
  )

  it("有「没有可输入槽」的判定，并会自动判题过去", () => {
    expect(SRC).toContain("hasEditableSlot")
    expect(SRC).toMatch(/if \(hasEditableSlot\) return/)
    expect(SRC).toMatch(/autoDoneKeyRef/)
  })

  it("只读槽上按空格/回车也能提交（否则焦点落上去就出不来）", () => {
    expect(SRC).toMatch(/if \(slot\.readonly\) \{/)
    expect(SRC).toMatch(/focusNearestEditable/)
    expect(SRC).toMatch(/onFocusCapture/)
  })
})
