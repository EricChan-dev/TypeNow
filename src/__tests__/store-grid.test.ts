import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

const css = readFileSync(
  join(process.cwd(), "src/app/home/store/store-stacking.css"),
  "utf8",
)

describe("课程广场：iPad 不横向溢出", () => {
  it("平板宽度限 3 列，窄平板限 2 列，不再让 auto-fill 排出四列", () => {
    expect(css).toMatch(
      /@media \(max-width: 1366px\)[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/,
    )
    expect(css).toMatch(
      /@media \(max-width: 1100px\)[\s\S]*?grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/,
    )
    expect(css).not.toMatch(/repeat\(4, minmax\(0, 1fr\)\)/)
  })

  it("卡片与标题允许收缩，长英文标题不会把 1fr 轨道撑宽", () => {
    expect(css).toMatch(/\.TypeList li \{\s*min-width: 0;/)
    expect(css).toMatch(/overflow-wrap: anywhere/)
  })
})
