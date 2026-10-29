import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 「选择练习模式」弹窗（进入学习前选模式）的源码契约。
 *
 * 组件依赖真实点击与路由跳转，node 环境跑不起来，沿用仓库既有的做法：
 * 用源码文本断言锁住产品语义——五张模式卡、取消/开始练习双按钮、
 * 跳转必须带 mode 参数、课程详情页点课节先弹窗而不是直接跳练习页。
 *
 * 2026-11 用户决策：弹窗只保留**极简（mini）**一套皮肤。
 * 此前「五皮肤 + 悬浮切换舱 + localStorage 记忆」的提案版已删除，
 * 下面的断言反向锁住「别再加回来」。
 */

const ROOT = process.cwd()
const MODAL = "src/components/home/learn/ModeSelectModal.tsx"
// 画的部分已抽到 ModePicker（视频跟练共用一个框），所以「取消/ESC/遮罩/portal」
// 这些壳层断言要看那份文件；ModeSelectModal 只剩「四模式 + 跳 learn 页」的职责。
const PICKER = "src/components/home/learn/ModePicker.tsx"
const DETAIL = "src/components/home/courses/CourseDetailClient.tsx"
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("进入学习前的模式选择弹窗", () => {
  const code = stripComments(read(MODAL))
  const picker = stripComments(read(PICKER))

  it("五张模式卡与 practice-mode 词汇表一一对应", () => {
    // 模式取值必须走统一收口的 PRACTICE_MODES，不能本地再抄一份数组
    expect(code).toContain('from "@/lib/practice-mode"')
    expect(code).toMatch(/PRACTICE_MODES\.map\(/)
    // 每个模式都有角标与描述文案
    for (const m of ["dictation", "puzzle", "learning", "speaking"]) {
      expect(code).toContain(`${m}:`)
    }
  })

  it("取消 / 开始练习 两个按钮都在", () => {
    expect(picker).toContain("取消")
    expect(picker).toContain("开始练习")
  })

  it("开始练习带 mode 参数跳转练习页", () => {
    expect(code).toMatch(/\/home\/learn\/\$\{courseId\}\?lesson=\$\{lessonId\}&mode=\$\{m\}/)
  })

  it("ESC 与点遮罩都能关闭，关闭接口统一走 onClose", () => {
    expect(picker).toMatch(/"Escape"/)
    expect(picker).toMatch(/if \(e\.target === e\.currentTarget\) onClose\(\)/)
  })

  it("portal 到 body：详情页外层有定位容器，遮罩必须盖满视口", () => {
    expect(picker).toMatch(/createPortal\(/)
    expect(picker).toMatch(/,\s*document\.body/)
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

describe("只保留极简清单（2026-11 用户决策）", () => {
  const code = stripComments(read(MODAL))
  const picker = stripComments(read(PICKER))
  const css = read("src/app/home/courses/mode-select-modal.css")

  it("弹窗只用 msm--mini 一套皮肤，其余四套与切换舱都不再存在", () => {
    expect(picker).toContain("msm--mini")
    for (const gone of ["GallerySkin", "SheetSkin", "NeonSkin", "BentoSkin", "SKINS", "SKIN_VIEWS"]) {
      expect(code).not.toContain(gone)
    }
    expect(code).not.toContain("msm-skin-dock")
    expect(code).not.toContain("msm-skin-dot")

    for (const cls of [".msm--gallery", ".msm--sheet", ".msm--neon", ".msm--bento", ".msm-skin-dock"]) {
      expect(css).not.toContain(cls)
    }
    expect(css).toContain(".msm--mini")
  })

  it("不再记忆皮肤选择（typenow:msm-skin 已删除）", () => {
    expect(code).not.toContain("typenow:msm-skin")
    expect(code).not.toContain("SKIN_STORAGE_KEY")
    expect(code).not.toContain("localStorage")
  })

  it("极简清单不依赖任何模式图片（零图片，开合最快）", () => {
    expect(code).not.toContain("/mode-cards/")
    expect(picker).not.toContain("/mode-cards/")
    expect(css).not.toContain("/mode-cards/")
    // 模式图标走 lucide 的色块，不接 jpg 底图
    expect(picker).toContain("msm-m-ico")
    expect(css).toContain(".msm-m-ico--dictation")
  })

  it("ESC 关闭仍在，neon 的数字键快选随皮肤一起删除", () => {
    expect(picker).toMatch(/"Escape"/)
    expect(code).not.toContain("Number(e.key)")
  })

  it("路由仍挂同一份样式文件", () => {
    const page = read("src/app/home/courses/[courseId]/page.tsx")
    expect(page).toContain("mode-select-modal.css")
  })
})
