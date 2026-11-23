/**
 * 视频跟练的四种模式 —— 与文本课的 `lib/practice-mode.ts` **刻意分开**。
 *
 * 文本课的四模式（听的/拼图/学习/口语）挂在 `practice_sessions.mode` 这个
 * 数据库枚举上，进度单位是「句序下标」；视频跟练的进度单位是「秒」，而且
 * 模式语义完全不同（看片 / 中译英 / 听写 / 跟读）。硬共用一套枚举会让存量
 * 进度对不上位置，所以这里另开一份取值表。
 *
 * 与句乐部的对应关系（用户 2026-11 明确要求）：
 *   观看模式   看视频、磨语感，零输入
 *   中译英模式 给中文提示 + 单词划线，把英文敲出来
 *   听写模式   不给任何文字提示，只放台词声音
 *   跟读模式   跟着台词朗读，AI 打分
 *
 * 难度：句乐部每模式有简单/中等/困难三档，**我们只做一档**（用户决定）。
 * 因此这里不出现难度字段，将来要加也应该是独立维度，别塞进模式枚举。
 *
 * 纯净模块：不 import React / 数据库，服务端与浏览器端共用。
 */

export const VIDEO_PRACTICE_MODES = ["watch", "c2e", "dictation", "shadowing"] as const

export type VideoPracticeMode = (typeof VIDEO_PRACTICE_MODES)[number]

/**
 * 默认进中译英模式。
 *
 * 原先是「观看」（先看清楚再动手，和句乐部「先上观看模式做首屏缓冲」一致），
 * 但用户 2026-11 明确要求默认改成中译英：视频跟练的核心动作是「把英文敲出来」，
 * 默认停在只看不练的观看模式，等于每次进来都多一步选择。观看仍留在选择框里，
 * 想先磨语感可以手动选。
 */
export const DEFAULT_VIDEO_MODE: VideoPracticeMode = "c2e"

export const VIDEO_MODE_LABELS: Record<VideoPracticeMode, string> = {
  watch: "观看模式",
  c2e: "中译英模式",
  dictation: "听写模式",
  shadowing: "跟读模式",
}

/** 弹窗里每条右侧的小角标（沿用文本课那个弹窗的视觉位置）。 */
export const VIDEO_MODE_TAGS: Record<VideoPracticeMode, string> = {
  watch: "先看一遍",
  c2e: "看中文说英文",
  dictation: "只靠耳朵",
  shadowing: "开口跟读",
}

/** 弹窗里的一行描述：说清楚「要不要敲键盘、要不要开口」。 */
export const VIDEO_MODE_DESCS: Record<VideoPracticeMode, string> = {
  watch: "只播放画面与台词，不要求输入，先把语气和情节看进来",
  c2e: "给出中文和每个单词的下划线，把英文句子敲出来",
  dictation: "不给任何文字提示，只放这一句的声音，听写完再核对",
  shadowing: "句子播完后跟着读一遍，AI 给发音打分",
}

export function isVideoPracticeMode(value: unknown): value is VideoPracticeMode {
  return typeof value === "string" && (VIDEO_PRACTICE_MODES as readonly string[]).includes(value)
}

/** URL 里的 `?mode=` 可能是脏值，收敛到默认模式而不是抛错。 */
export function parseVideoMode(value: unknown): VideoPracticeMode {
  return isVideoPracticeMode(value) ? value : DEFAULT_VIDEO_MODE
}

/** 练习页地址：带 lesson 与 mode，两处拼法统一在这里，避免各自漏参数。 */
export function videoPracticeHref(
  courseId: string,
  lessonId: string,
  mode: VideoPracticeMode,
): string {
  return `/home/animation/${courseId}?lesson=${lessonId}&mode=${mode}`
}

/** 需要敲键盘接投影的模式（中译英 / 听写）。观看与跟读都不进逐词输入。 */
export function modeUsesTyping(mode: VideoPracticeMode): boolean {
  return mode === "c2e" || mode === "dictation"
}
