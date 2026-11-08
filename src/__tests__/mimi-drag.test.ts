/**
 * 小咪拖动：位置必须由外层浮动容器统一管理。
 * 如果 pointerdown 仍然直接 onActivate，用户一按就开始拖，面板会先弹出来。
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("AI 小咪拖动", () => {
  it("浮动容器接管 pointer 事件并持久化位置", () => {
    const src = read("src/components/layout/AiChatWidget.tsx")
    expect(src).toContain("onMimiPointerDown")
    expect(src).toContain("setPointerCapture")
    expect(src).toContain("typenow_mimi_pos")
    expect(src).toContain("clampMimiPos")
  })

  it("按钮本身不在 pointerdown 时打开面板", () => {
    const src = read("src/components/layout/MimiCat.tsx")
    expect(src).not.toContain("onPointerDown={() => {\n        onActivate()")
  })
})
