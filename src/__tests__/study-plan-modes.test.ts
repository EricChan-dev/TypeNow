import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// node 环境不挂载 React/MySQL；与 study-plan-exit.test.ts 同用「源码标记」手法，
// 钉住批次 C 的两条路由契约：
//   C3 session 路由新增 mode=wrong（错词强化）/ mode=free（自由练习）；
//   C4 answer 路由新增 mode 入参并把每次作答写进 study_plan_answers 流水。
const sessionSource = readFileSync("src/app/api/study-plan/session/route.ts", "utf8")
const answerSource = readFileSync("src/app/api/study-plan/answer/route.ts", "utf8")

describe("study plan session：wrong/free 模式（C3）", () => {
  it("wrong 分支：learning 且 wrongCount>0，weak 序取 ≤20", () => {
    expect(sessionSource).toMatch(/modeParam === "wrong"/)
    expect(sessionSource).toMatch(/eq\(studyPlanWords\.status, "learning"\)/)
    expect(sessionSource).toMatch(/gt\(studyPlanWords\.wrongCount, 0\)/)
    expect(sessionSource).toMatch(/resolveFreeOrder\(/)
    expect(sessionSource).toMatch(/WRONG_BATCH = 20/)
  })

  it("wrong/free 响应带自己的 mode 标记，前端零特殊分支", () => {
    expect(sessionSource).toMatch(/mode: "wrong"/)
    expect(sessionSource).toMatch(/mode: "free"/)
  })

  it("free 分支：count 默认 20 且 clamp 1..100（「全部」=100）", () => {
    expect(sessionSource).toMatch(/FREE_DEFAULT_COUNT = 20/)
    expect(sessionSource).toMatch(/FREE_MAX_COUNT = 100/)
    expect(sessionSource).toMatch(/Math\.min\(FREE_MAX_COUNT, Math\.max\(1, /)
  })

  it("free 参数非法：order 未知值 / count 非数字 → 400", () => {
    expect(sessionSource).toMatch(/error: "invalid_order"/)
    expect(sessionSource).toMatch(/error: "invalid_count"/)
    expect(sessionSource.match(/status: 400/g)!.length).toBeGreaterThanOrEqual(2)
  })

  it("unitIds 越权课时静默过滤：与本计划课程课时集合求交集", () => {
    expect(sessionSource).toMatch(/searchParams\.get\("unitIds"\)/)
    expect(sessionSource).toMatch(/courseSet\.has\(/)
  })

  it("既有两模式与批次不变：UNIT_BATCH=15 / REVIEW_BATCH=20 原样保留", () => {
    expect(sessionSource).toMatch(/UNIT_BATCH = 15/)
    expect(sessionSource).toMatch(/REVIEW_BATCH = 20/)
  })
})

describe("study plan answer：mode 入参 + 作答流水（C4）", () => {
  it("mode 缺省按 unit 落库（兼容一期不带 mode 的旧客户端）", () => {
    // 审查后口径：mode 为空串/纯空白也视为缺省（(body.mode ?? "").trim() || "unit"）。
    expect(answerSource).toMatch(/\(body\.mode \?\? ""\)\.trim\(\) \|\| "unit"/)
  })

  it("非法 mode → 400 invalid_mode", () => {
    expect(answerSource).toMatch(/error: "invalid_mode"/)
  })

  it("三条成功路径（首答/dup 重算/复答）都在 SRS 更新成功后写流水", () => {
    expect(answerSource).toMatch(/insert\(studyPlanAnswers\)/)
    // 定义处 1 次 + 调用处 3 次：首答、并发撞库后的 dup 重算、复答各写一条。
    expect(answerSource.match(/await logStudyPlanAnswer\(/g)).toHaveLength(3)
  })

  it("流水写入软失败：try/catch 包裹，console.error 但不阻断作答响应", () => {
    expect(answerSource).toMatch(
      /try \{[\s\S]{0,200}insert\(studyPlanAnswers\)[\s\S]{0,200}\} catch \(err\) \{[\s\S]{0,120}console\.error/
    )
  })
})
