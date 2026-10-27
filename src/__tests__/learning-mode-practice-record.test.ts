/**
 * 学习模式（原指法练习）必须写 practice_records。
 *
 * 2026-10-27 生产排查（用户 b19074cc / 175****7573）：学习模式照着整句敲了
 * 30 分钟、practice_sessions 推进到 48/53，但 practice_records 全表 0 行 ——
 * 因为 `handleFingeringResult` 只发 /api/practice/sessions，从不发
 * /api/practice/record，于是首页统计、打卡、学习档案、错题本全部不认这个模式。
 *
 * 修复后整句打完要补一条 practice/record（attemptId 幂等），且**刻意不发
 * coins/earn**：学习模式整句英文全程可见，perfect 只取决于手滑次数，照屏敲
 * 就能白嫖金币（金币可兑换会员天数），金币只认听写/拼图与口语路径。
 *
 * 本测试用源码断言（组件未接测试环境，与 practice-completion-sfx.test.ts 同风格），
 * 防止有人把这条上报又删掉、或顺手把金币白嫖口子接回来。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8")

/** 截取 handleFingeringResult 整个 useCallback 块（到下一个「── 收藏」分节头为止）。 */
function fingeringCallbackSource(): string {
  const src = read("src/components/home/learn/DictationPractice.tsx")
  const start = src.indexOf("const handleFingeringResult = useCallback(")
  expect(start).toBeGreaterThan(0)
  const end = src.indexOf("// ── 收藏当前句", start)
  expect(end).toBeGreaterThan(start)
  return src.slice(start, end)
}

describe("学习模式写练习记录", () => {
  it("handleFingeringResult 整句打完发 /api/practice/record，带原句、击键错误数与幂等凭证", () => {
    const block = fingeringCallbackSource()
    expect(block).toContain('"/api/practice/record"')
    expect(block).toContain("sentenceId: parentId")
    expect(block).toContain("mistakes: mistakeCount")
    expect(block).toContain("userInput: sentence?.english ?? null")
    expect(block).toContain("attemptId: newRoundId()")
  })

  it("学习路径不发 /api/coins/earn（照屏敲不能白嫖金币）", () => {
    const block = fingeringCallbackSource()
    // 只断言 fetch 调用本身 —— 注释里允许出现端点名（解释为什么不发）。
    expect(block).not.toContain('fetch("/api/coins/earn"')
    expect(block).not.toContain('type: "sentence"')
  })

  /*
    2026-11 用户原话：「怎么没有句子完成态了」。学习模式整句打完原来直接
    `advance()`，完成态（复习屏：译文/音标/结构）一闪而过甚至完全不出现。
    收尾改成与听写/拼图一致：进 `status === "review"` 停住，自动下一句与否
    交给 `playReviewAudio` 里的 `autoNext` 判定。
  */
  it("学习模式整句打完进复习屏（完成态），不再直接 advance()", () => {
    const block = fingeringCallbackSource()
    expect(block).toContain('setStatus("review")')
    expect(block).toContain("void playReviewAudio()")
    // 直接推进的那一行必须消失 —— 它正是跳过完成态的元凶。
    expect(block).not.toMatch(/\n\s+advance\(\)\n/)
  })

  it("attemptId 幂等闸门在服务端：practice/record 认 attemptId + 唯一键", () => {
    const route = read("src/app/api/practice/record/route.ts")
    expect(route).toContain("normalizeAttemptId")
    expect(route).toContain("recordPracticeOnce")
  })

  it("practice_records 的 (user_id, attempt_id) 唯一键仍在 schema 里", () => {
    const schema = read("src/lib/db/schema.ts")
    expect(schema).toContain("attemptId: varchar(\"attempt_id\", { length: 36 })")
  })
})
