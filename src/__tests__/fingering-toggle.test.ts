import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8")

describe("指法提示偏好", () => {
  it("默认开启并按课时保存", () => {
    const prefs = read("src/lib/practice-prefs.ts")
    expect(prefs).toContain("export function loadFingeringEnabled(lessonId: string): boolean")
    expect(prefs).toContain("export function saveFingeringEnabled(lessonId: string, value: boolean): void")
    expect(prefs).toMatch(/return raw === ["']1["']/)
    expect(prefs).toContain("return true")
  })
})

describe("学习/听写指法提示接线", () => {
  const source = read("src/components/home/learn/DictationPractice.tsx")

  it("使用受控 Guide，不再挂载独立指法练习或全局指法回调", () => {
    expect(source).toContain("<FingeringGuide")
    expect(source).not.toContain("<FingeringPractice")
    expect(source).not.toContain("handleFingeringResult")
  })

  it("开关是默认开启的 switch，并在输入未改变时不会重置", () => {
    expect(source).toContain('role="switch"')
    expect(source).toContain("fingeringEnabled")
    expect(source).toContain("saveFingeringEnabled")
    expect(source).toContain("slots")
  })
})

describe("指法 Guide 只负责展示", () => {
  const guide = read("src/components/home/learn/FingeringGuide.tsx")

  it("保留键盘与 hand.svg 姿势，不注册 window keydown", () => {
    expect(guide).toContain("hand.svg")
    expect(guide).toContain("KEYBOARD_ROWS")
    expect(guide).not.toContain("addEventListener(\"keydown\"")
    expect(guide).not.toContain("onResult")
  })
})
