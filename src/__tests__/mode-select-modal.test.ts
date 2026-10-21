import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 「选择练习模式」弹窗（进入学习前选模式）的源码契约。
 *
 * 组件依赖真实点击与路由跳转，node 环境跑不起来，沿用仓库既有的做法：
 * 用源码文本断言锁住产品语义——五张模式卡、取消/开始练习双按钮、
 * 跳转必须带 mode 参数、课程详情页点课节先弹窗而不是直接跳练习页。
 */

const ROOT = process.cwd()
const MODAL = "src/components/home/learn/ModeSelectModal.tsx"
const DETAIL = "src/components/home/courses/CourseDetailClient.tsx"
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("进入学习前的模式选择弹窗", () => {
  const code = stripComments(read(MODAL))

  it("五张模式卡与 practice-mode 词汇表一一对应", () => {
    // 模式取值必须走统一收口的 PRACTICE_MODES，不能本地再抄一份数组
    expect(code).toContain('from "@/lib/practice-mode"')
    expect(code).toMatch(/PRACTICE_MODES\.map\(/)
    // 每个模式都有角标与描述文案
    for (const m of ["dictation", "puzzle", "learning", "speaking", "fingering"]) {
      expect(code).toContain(`${m}:`)
    }
  })

  it("取消 / 开始练习 两个按钮都在", () => {
    expect(code).toContain("取消")
    expect(code).toContain("开始练习")
  })

  it("开始练习带 mode 参数跳转练习页", () => {
    expect(code).toMatch(/\/home\/learn\/\$\{courseId\}\?lesson=\$\{lessonId\}&mode=\$\{m\}/)
  })

  it("ESC 与点遮罩都能关闭，关闭接口统一走 onClose", () => {
    expect(code).toMatch(/"Escape"/)
    expect(code).toMatch(/if \(e\.target === e\.currentTarget\) onClose\(\)/)
  })

  it("portal 到 body：详情页外层有定位容器，遮罩必须盖满视口", () => {
    expect(code).toMatch(/createPortal\(/)
    expect(code).toMatch(/,\s*document\.body/)
  })

  it("课程详情页点课节先弹弹窗，不再直接跳练习页", () => {
    const d = stripComments(read(DETAIL))
    expect(d).toContain("ModeSelectModal")
    // 预选模式读本课时的上次模式（没有则听写）
    expect(d).toMatch(/modeStorageKey\(lessonId\)/)
    expect(d).toMatch(/resolvePracticeMode\(\{ storedMode: stored \}\)/)
    // startLesson 不再直接 push 练习页
    expect(d).not.toMatch(/router\.push\(`\/home\/learn\/\$\{courseId\}\?lesson=\$\{lessonId\}`\)/)
  })

  it("样式文件挂到课程详情路由", () => {
    const page = read("src/app/home/courses/[courseId]/page.tsx")
    expect(page).toContain("mode-select-modal.css")
  })
})

describe("五皮肤与悬浮切换舱（2026-10 提案落地）", () => {
  const code = stripComments(read(MODAL))
  const css = read("src/app/home/courses/mode-select-modal.css")

  it("五套皮肤全部注册：gallery / sheet / neon / mini / bento", () => {
    expect(code).toMatch(/SKINS = \["gallery", "sheet", "neon", "mini", "bento"\] as const/)
    for (const s of ["GallerySkin", "SheetSkin", "NeonSkin", "MiniSkin", "BentoSkin"]) {
      expect(code).toContain(`function ${s}(`)
    }
    expect(code).toMatch(/const SKIN_VIEWS: Record<Skin, typeof GallerySkin>/)
  })

  it("悬浮切换舱：role=toolbar + data-skin + aria-pressed", () => {
    expect(code).toContain('className="msm-skin-dock"')
    expect(code).toMatch(/role="toolbar"/)
    expect(code).toMatch(/data-skin=\{s\}/)
    expect(code).toMatch(/aria-pressed=\{s === skin\}/)
  })

  it("皮肤选择写入 localStorage（typenow:msm-skin），下次打开保持", () => {
    expect(code).toContain('SKIN_STORAGE_KEY = "typenow:msm-skin"')
    expect(code).toMatch(/localStorage\.setItem\(SKIN_STORAGE_KEY, skin\)/)
    expect(code).toMatch(/localStorage\.getItem\(SKIN_STORAGE_KEY\)/)
  })

  it("neon 皮肤支持数字键 1-5 直选 + Enter 开始（仅焦点在 body 时）", () => {
    expect(code).toMatch(/const i = Number\(e\.key\)/)
    expect(code).toMatch(/i >= 1 && i <= PRACTICE_MODES\.length/)
    expect(code).toMatch(/document\.activeElement === document\.body/)
  })

  it("样式文件覆盖全部五套皮肤与切换舱", () => {
    for (const cls of [
      ".msm--gallery",
      ".msm--sheet",
      ".msm--neon",
      ".msm--mini",
      ".msm--bento",
      ".msm-skin-dock",
      ".msm-overlay--sheet",
    ]) {
      expect(css).toContain(cls)
    }
  })
})
