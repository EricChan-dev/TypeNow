import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

/**
 * 批次 C（C8）界面与接口标记测试：学习计划三块内容（概览 / 生词本 / 学习记录）
 * 与四种练习模式必须同时留在 UI 上，避免后续重构静默删掉其中一块。
 *
 * node 环境不挂载 React，所以只钉源码标记；交互行为由 tsc + 手工自查覆盖。
 */
const client = readFileSync("src/components/home/StudyPlanClient.tsx", "utf8")
const units = readFileSync("src/app/api/study-plan/units/route.ts", "utf8")

describe("学习计划界面：三 Tab 与四个练习入口（C6+C8）", () => {
  it("三个 Tab 都在（概览 / 生词本 / 学习记录）", () => {
    expect(client).toContain('label: "概览"')
    expect(client).toContain("生词本")
    expect(client).toContain("学习记录")
  })

  it("四个练习入口的标题文案都在", () => {
    expect(client).toContain("全书到期复习")
    expect(client).toContain("错词强化")
    expect(client).toContain("自由练习")
    expect(client).toContain("智能逐单元学习")
  })

  it("四种模式的展示名齐全（会话头/结束屏/学习记录共用）", () => {
    expect(client).toMatch(/const MODE_LABEL[\s\S]{0,200}单元练习[\s\S]{0,80}到期复习[\s\S]{0,80}错词强化[\s\S]{0,80}自由练习/)
  })

  it("作答时把模式一起报给接口（否则学习记录分不清练的是哪种）", () => {
    expect(client).toContain("mode: data.mode")
  })

  it("自由练习弹层可以按单元、数量、顺序配置", () => {
    expect(client).toContain("练习范围（不选单元即整本已学词）")
    expect(client).toMatch(/FREE_COUNTS = \[20, 50, 100\]/)
    expect(client).toMatch(/FREE_ORDERS[\s\S]{0,300}薄弱优先[\s\S]{0,120}课本顺序[\s\S]{0,120}随机/)
  })

  it("智能逐单元学习：挑第一个未学完且有词的单元", () => {
    expect(client).toMatch(/units\.find\(\(u\) => u\.total > 0 && u\.status !== "done"\)/)
  })
})

describe("units 路由：补 due 与 wrongNow（C6 数据面）", () => {
  it("进度行取 nextReviewAt 并按单元统计到期数", () => {
    expect(units).toContain("nextReviewAt")
    expect(units).toContain("dueByUnit")
    expect(units).toMatch(/due: dueByUnit\.get\(u\.id\) \?\? 0/)
  })

  it("错词强化入口的计数：有错词且仍处于学习中", () => {
    expect(units).toMatch(/wrongNow/)
    expect(units).toMatch(/r\.status === "learning" && r\.wrongCount > 0/)
  })
})

describe("作答流水表：迁移与 schema 口径一致（C3/C4）", () => {
  const migration = readFileSync("db/migrations/00046_study_plan_answers.sql", "utf8")
  const schema = readFileSync("src/lib/db/schema.ts", "utf8")

  it("迁移建 study_plan_answers 且明示需要手动执行（生产库只读）", () => {
    expect(migration).toContain("study_plan_answers")
    expect(migration).toContain("是否需要手动执行：需要")
  })

  it("schema 的 mode 枚举与服务端白名单四值一致", () => {
    expect(schema).toMatch(/mode: mysqlEnum\("mode", \["unit", "review", "wrong", "free"\]\)/)
  })
})
