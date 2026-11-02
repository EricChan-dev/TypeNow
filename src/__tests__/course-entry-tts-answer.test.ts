/**
 * 三处用户反馈的源码契约：
 *   1. 课程广场 / 教材同步里「已加入我的课程」的卡片要直接进学习详情，
 *      否则那条路径没有「开始学习」入口；
 *   2. 全站默认音色统一为「有雅婷」，服务端缺省回退不再是小美；
 *   3. 练习页「看答案」浮层只保留单词视图（不要语法结构），复用复习屏组件。
 *
 * 都依赖真实点击/浏览器能力，node 环境跑不起来，沿用仓库既有的源码断言。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("已加入的课程：列表卡片直连学习详情", () => {
  it("列表接口按「已获取 ∪ 练习过」计算 owned", () => {
    const src = stripComments(read("src/app/api/courses/list/route.ts"))
    expect(src).toContain("userAcquiredCourses")
    expect(src).toContain("userCourseProgress")
    expect(src).toMatch(/owned: ownedIds\.has\(row\.id\)/)
  })

  it("课程卡：owned 时走 /home/courses，否则仍走商城详情", () => {
    const src = stripComments(read("src/components/home/store/CourseCard.tsx"))
    // 链接改由 @/lib/course-origin 拼（会追加 ?from=），详情页的返回条据此
    // 回到用户真正来的那一页；这里断言「owned 走学习详情、否则走商城详情」不变。
    // 2026-11 起多了一层「视频课例外」：视频课的学习详情在 /home/animation/[id]，
    // 句子课那条 /home/courses/[id] 里没有播放器，点进去等于迷路。所以这里不再
    // 是二元三目，而是「视频 → 动画页 / 已拥有 → 学习详情 / 否则 → 商城详情」。
    expect(src).toMatch(/course\.contentType === "video"\s*\?\s*videoCourseHref\(course\.id\)/)
    expect(src).toMatch(/isMine \|\| course\.owned\s*\?\s*courseDetailHref\(course\.id, from\)/)
    expect(src).toMatch(/storeDetailHref\(course\.id, from\)/)
  })

  it("教材同步卡：owned 时直接进学习详情", () => {
    const src = stripComments(read("src/components/home/TextbookSyncClient.tsx"))
    expect(src).toMatch(/course\.owned/)
    // 两种去向都带 from=textbook：详情页返回时回教材同步，而不是扔回课程列表
    expect(src).toMatch(/courseDetailHref\(course\.id, "textbook"\)/)
    expect(src).toMatch(/withCourseOrigin\(`\/home\/store\/\$\{course\.id\}\?source=textbook-sync`, "textbook"\)/)
  })

  it("Course 类型带 owned 字段（列表接口唯一来源）", () => {
    const src = stripComments(read("src/types/course.ts"))
    expect(src).toMatch(/owned\?: boolean/)
  })
})

describe("默认音色统一为有雅婷", () => {
  it("服务端缺省回退不再是小美，改用共享常量", () => {
    const src = read("src/app/api/youdao/tts/route.ts")
    expect(src).not.toContain('"youxiaomei"')
    expect(src).toContain("DEFAULT_YOUDAO_VOICE")
  })

  it("客户端 tts-client 不传音色时补默认（单词本等入口）", () => {
    const src = read("src/lib/tts-client.ts")
    expect(src).toMatch(/params\.voiceName \|\| DEFAULT_YOUDAO_VOICE/)
  })

  it("共享常量的值是有雅婷", () => {
    const src = read("src/lib/tts-defaults.ts")
    expect(src).toContain('DEFAULT_YOUDAO_VOICE = "youyating"')
  })
})

describe("看答案浮层：只要单词视图", () => {
  it("浮层不再有结构化模式与切换按钮", () => {
    const src = stripComments(read("src/components/home/learn/DictationPractice.tsx"))
    expect(src).not.toContain("hintStructured")
    expect(src).toMatch(/<AnnotatedSentence sentence=\{sentence\} \/>/)
  })

  it("句子单词视图抽成共用组件，复习屏与浮层同源", () => {
    const src = stripComments(read("src/components/home/learn/AnnotatedSentence.tsx"))
    expect(src).toContain('className="annotated-sentence"')
    expect(src).toContain("clickable-word")
    // 复习屏也用它
    const practice = stripComments(read("src/components/home/learn/DictationPractice.tsx"))
    expect(practice).toMatch(/<AnnotatedSentence sentence=\{sentence\} \/>/)
  })
})
