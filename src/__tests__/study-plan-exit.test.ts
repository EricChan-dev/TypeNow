import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// node 环境不挂载 React；钉住两个退出入口与持久化期间的保护。
const source = readFileSync("src/components/home/StudyPlanClient.tsx", "utf8")
describe("study plan exit wiring", () => {
  it("退出统一等待概览刷新，再卸载会话", () => {
    expect(source).toMatch(/await session\.refresh\(\)\s+setSession\(null\)/)
    expect(source.match(/onClick=\{onExit\}/g)).toHaveLength(2)
  })
  it("提交期间禁止提前退出，避免刷新发生在保存之前", () => {
    expect(source).toMatch(/onClick=\{onExit\}\s+disabled=\{busy\}/)
  })
})
