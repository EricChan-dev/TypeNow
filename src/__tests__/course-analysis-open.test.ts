/**
 * 课节分析（语法点 / 句子复杂度）对所有登录用户开放 —— 2026-10 产品决定。
 *
 * 之前是「免费用户仅可查看第一课节的 AI 分析，开通会员解锁全部课节」：
 * 服务端 403 pro_required + 前端渲染会员锁。产品判断是这两块属于理解课文的
 * 辅助信息，锁起来只会让免费用户觉得课程残缺；付费边界在句子正文试学。
 *
 * 组件与接口都依赖数据库/浏览器，这里沿用仓库惯用的源码契约测试钉住三件事：
 *   1. 接口不再按会员身份 403；
 *   2. 前端不再有 locked 分支（也不再有那段会员锁文案）；
 *   3. 学员可见的文案里不再出现「AI 生成 / AI 分析」这类实现细节。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (f: string) => fs.readFileSync(path.join(ROOT, f), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

const API = stripComments(read("src/app/api/lessons/[id]/ai/route.ts"))
const DETAIL = stripComments(read("src/components/home/courses/CourseDetailClient.tsx"))

describe("课节分析不再按会员身份设门", () => {
  it("接口里没有 403 pro_required，也没有会员态判定", () => {
    expect(API).not.toContain("pro_required")
    expect(API).not.toContain("checkAndExpirePro")
    // 只保留「必须登录」这一道门。
    // 2026-10-24：登录校验与 AI 配额一起收敛进了 withAiQuota 包装器，
    // 「请先登录」的字面量搬到了 lib/ai-quota。这里改成断言"用了那道闸"，
    // 比断言某个字符串更贴近真正要守的东西：接口必须有登录校验。
    expect(API).toContain("withAiQuota")
    const GUARD = stripComments(read("src/lib/ai-quota.ts"))
    expect(GUARD).toContain("请先登录")
    expect(GUARD).toContain("reserveAiQuota")
  })

  it("前端展开任意课节都发请求，没有 locked 分支", () => {
    expect(DETAIL).not.toContain("ai-locked")
    expect(DETAIL).not.toMatch(/locked=\{/)
    // 懒加载条件只剩「没拉过 / 上次失败」
    expect(DETAIL).toMatch(/isExpanding && \(!aiSlot \|\| aiSlot === "error"\)/)
  })

  it("会员锁文案已删除", () => {
    expect(DETAIL).not.toContain("免费用户仅可查看第一课节")
  })
})

describe("学员可见文案不写「AI 生成 / AI 分析」", () => {
  it("课节分析的状态文案去掉 AI 前缀", () => {
    expect(DETAIL).toContain("正在分析课节内容…")
    expect(DETAIL).toContain("分析加载失败，收起后重新展开可重试")
    expect(DETAIL).toContain("暂未产出该块内容")
    expect(DETAIL).not.toContain("AI 正在分析")
    expect(DETAIL).not.toContain("AI 暂未产出")
  })

  it("课程简介保留「仅供参考」，但不写「由 AI 生成」", () => {
    expect(DETAIL).toContain("仅供参考")
    expect(DETAIL).not.toContain("内容由 AI 根据课程内容生成")
    expect(DETAIL).not.toContain("AI 正在生成课程简介")
  })

  it("单词卡片与词典页的来源说明同样不提 AI", () => {
    const card = stripComments(read("src/components/home/learn/WordDetailCard.tsx"))
    const dict = stripComments(read("src/components/home/DictionaryClient.tsx"))
    expect(card).not.toContain("由 AI 生成")
    expect(dict).not.toContain("由 AI 生成")
    expect(card).toContain("补充释义")
    expect(dict).toContain("补充释义")
  })
})
