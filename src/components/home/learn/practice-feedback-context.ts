/**
 * 练习页「意见反馈」的上下文登记处（2026-11 用户要求：反馈时自动带上当前练习内容）。
 *
 * 为什么是模块级单例而不是 props / context：
 *   反馈按钮挂在练习外壳（`DictationPractice` 顶栏），而「当前练到哪句话」
 *   在深层子组件里随句切换 —— 走 props 要穿透十几层，走 React context 会让
 *   每换一句就重渲染整个壳。单例只在**打开弹窗那一刻**被读走，句间切换
 *   零成本。练习壳四种模式共用，所以这里登记一次即全覆盖。
 *
 * 纯净模块：不 import React、不碰 DOM，vitest 直接可测。
 */

/** 一条练习上下文。字段都可能缺（课程名没加载出来 / 句子还没就绪），按缺省跳过。 */
export interface PracticeFeedbackContext {
  course?: string
  lesson?: string
  mode?: string
  sentence?: string
}

let current: PracticeFeedbackContext | null = null

/** 外壳在课程/课时/句子变化时登记最新上下文（覆盖式，不需要清理旧字段）。 */
export function setPracticeFeedbackContext(ctx: PracticeFeedbackContext | null): void {
  current = ctx
}

/** 打开反馈弹窗时读取。未登记过返回 null（比如弹窗被复用在非练习页面）。 */
export function getPracticeFeedbackContext(): PracticeFeedbackContext | null {
  return current
}

/**
 * 把上下文格式化成拼在反馈正文**后面**的后缀。
 *
 * 用一行 `·` 分隔而不是多行：后台反馈列表是纯文本展示，一行最省纵向空间；
 * 前缀「自动附带」+ 分隔线让后台一眼分清用户原话和系统附加信息。
 * 空上下文（null / 全字段缺失）返回空串 —— 调用方据此不显示附带预览。
 */
export function buildPracticeFeedbackSuffix(ctx: PracticeFeedbackContext | null): string {
  if (!ctx) return ""
  const parts: string[] = []
  if (ctx.course) parts.push(`课程：${ctx.course}`)
  if (ctx.lesson) parts.push(`课时：${ctx.lesson}`)
  if (ctx.mode) parts.push(`模式：${ctx.mode}`)
  if (ctx.sentence) parts.push(`当前内容：${ctx.sentence}`)
  if (parts.length === 0) return ""
  return `\n\n———\n【自动附带】${parts.join(" · ")}`
}
