/**
 * 练习页意见反馈（2026-11 用户要求：练习页增加意见反馈，反馈时带上当前练习内容）。
 *
 * 三个契约：
 *   1. 上下文单例（practice-feedback-context.ts）的登记/读取/格式化；
 *   2. FeedbackModal 支持可选 context —— 有则只读预览 + 计入 500 字上限 + 提交时拼接；
 *   3. DictationPractice 外壳登记上下文并挂反馈入口（四种模式共用一个壳，接一次全覆盖）。
 * 以及任务1的重设计：推广中心招募页「你已经是合伙人」横幅从几乎看不见的
 * emerald-200（暗色主题残留色，白底上不可读）换成金色身份卡。
 */
import { describe, it, expect, beforeEach } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  buildPracticeFeedbackSuffix,
  getPracticeFeedbackContext,
  setPracticeFeedbackContext,
  type PracticeFeedbackContext,
} from "@/components/home/learn/practice-feedback-context"

const root = process.cwd()
const read = (p: string) => readFileSync(join(root, p), "utf8")

describe("练习反馈上下文单例", () => {
  beforeEach(() => {
    setPracticeFeedbackContext(null)
  })

  it("登记后能原样读回；未登记时为 null", () => {
    expect(getPracticeFeedbackContext()).toBeNull()
    const ctx: PracticeFeedbackContext = {
      course: "人教PEP三年级上",
      lesson: "Unit 1 Hello",
      mode: "听写模式",
      sentence: "Hello, I'm Wu Binbin.",
    }
    setPracticeFeedbackContext(ctx)
    expect(getPracticeFeedbackContext()).toEqual(ctx)
  })

  it("后缀把课程/课时/模式/句子拼成一行，带【自动附带】前缀与分隔线", () => {
    const suffix = buildPracticeFeedbackSuffix({
      course: "人教PEP三年级上",
      lesson: "Unit 1 Hello",
      mode: "听写模式",
      sentence: "Hello, I'm Wu Binbin.",
    })
    expect(suffix).toContain("【自动附带】")
    expect(suffix).toContain("课程：人教PEP三年级上")
    expect(suffix).toContain("课时：Unit 1 Hello")
    expect(suffix).toContain("模式：听写模式")
    expect(suffix).toContain("当前内容：Hello, I'm Wu Binbin.")
    // 单行 · 分隔 —— 后台反馈列表是纯文本，一行最省空间
    expect(suffix).toContain(" · ")
  })

  it("部分字段缺失时跳过对应段；全空与 null 都返回空串（弹窗按无附带渲染）", () => {
    expect(buildPracticeFeedbackSuffix({ course: "只有课程" })).toContain("课程：只有课程")
    expect(buildPracticeFeedbackSuffix({ course: "只有课程" })).not.toContain("课时：")
    expect(buildPracticeFeedbackSuffix({})).toBe("")
    expect(buildPracticeFeedbackSuffix(null)).toBe("")
  })
})

describe("FeedbackModal 的 context 契约", () => {
  const src = () => read("src/components/home/FeedbackModal.tsx")

  it("props 增加可选 context，缺省不影响门户/学习中心既有调用", () => {
    expect(src()).toContain("context?: string")
  })

  it("输入框可用字数 = 500 - 上下文长度（接口对整条 content 校验 500 上限）", () => {
    expect(src()).toContain("const remaining = Math.max(0, 500 - contextLen)")
    expect(src()).toContain("setContent(e.target.value.slice(0, remaining))")
  })

  it("计数器显示「用户输入 + 上下文」总长，和后端校验口径一致", () => {
    expect(src()).toContain("{content.length + contextLen}/500")
  })

  it("提交时上下文原样拼在正文之后；无 context 时保持原样", () => {
    expect(src()).toContain("content: context ? `${content}${context}` : content")
  })

  it("有上下文时展示只读预览卡，让用户知道随反馈带上了什么", () => {
    expect(src()).toContain("将自动附带当前练习信息")
  })
})

describe("DictationPractice 外壳的反馈入口", () => {
  const src = () => read("src/components/home/learn/DictationPractice.tsx")

  it("外壳在课程/课时/模式/句子变化时登记上下文（四种模式共用一个壳，接一次全覆盖）", () => {
    expect(src()).toContain("setPracticeFeedbackContext({")
    expect(src()).toContain("course: courseTitle || undefined")
    expect(src()).toContain("lesson: lessonTitle || undefined")
    expect(src()).toContain("mode: PRACTICE_MODE_LABELS[mode]")
    expect(src()).toContain("sentence: sentence?.english || undefined")
  })

  it("顶栏有反馈按钮（title=意见反馈），点开时从单例固化上下文", () => {
    expect(src()).toContain('title="意见反馈"')
    expect(src()).toContain("setFeedbackSuffix(buildPracticeFeedbackSuffix(getPracticeFeedbackContext()))")
    expect(src()).toContain("setFeedbackOpen(true)")
  })

  it("弹窗挂在壳层根节点，带固化的上下文渲染", () => {
    expect(src()).toContain("<FeedbackModal")
    expect(src()).toContain("context={feedbackSuffix || undefined}")
  })
})

describe("推广中心招募页「你已经是合伙人」横幅重设计", () => {
  const src = () => read("src/app/home/partner/PartnerJoin.tsx")

  it("改为金色身份卡（合伙人版=金色，与 TierBadge 品牌语义一致）", () => {
    expect(src()).toContain("border-amber-300/70")
    expect(src()).toContain("bg-gradient-to-r from-amber-50")
    expect(src()).toContain("<Crown")
    expect(src()).toContain("合伙人版")
  })

  it("不再使用暗色主题残留的浅绿文字（白底上几乎不可读的根因）", () => {
    expect(src()).not.toContain("text-emerald-200/90")
    expect(src()).not.toContain("bg-emerald-400")
  })

  it("CTA 保持直达 /home/partner", () => {
    expect(src()).toContain('href="/home/partner"')
    expect(src()).toContain("前往推广中心")
  })
})
