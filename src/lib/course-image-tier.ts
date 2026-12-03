/**
 * 课程热度分档 —— 练习页配图的默认策略开关（2026-12-02 用户定）。
 *
 * 背景：句图池（`lib/sentence-images`）是人工排产的内容，热门课的句图覆盖
 * 也只有 ~5%；词图兜底（`lib/practice-image`）在整句阶段只认名词，功能句
 * （「I noticed that.」这类没有可画名词的句子）会落空 —— 这正是用户反馈
 * 「没有画面，点击单独单词的才有画面」的根因。
 *
 * 于是按课程热度分两档：
 * - 热度课：句图优先，缺图时词图兜底放宽到全部实词（`wordFallbackPos: "any"`，
 *   仍按词性跳过虚词），保证「几乎每句都有画面」；用户后续会补句图。
 * - 冷门课：配图默认关闭，练习页显示「此课程暂不支持图片」—— 避免
 *   「一句有一张、下一句没有」的观感（用户原话的诉求）。
 *
 * 用户在设置里**显式**拨过「显示配图」开关时，两档都以用户设置为准
 * （练习页用 `hasSentenceImagePref()` 区分「用户偏好」与「按档取默认」）。
 *
 * 分档依据是 `courses.learner_count`（真实学习人数，user/progress 每人每课 +1，
 * 与「最热门」排序同源）。门槛常量放在这里集中管理，调整只动这一行。
 */
export const COURSE_IMAGE_HOT_MIN_LEARNERS = 100

export type CourseImageTier = "hot" | "cold"

export interface CourseImageTierMeta {
  /** 课程来源名（`courses.source_name`）；句乐部导入的 2026 同步课统一为 `"教材库"`。 */
  sourceName?: string | null
}

export function courseImageTier(
  learnerCount: number | null | undefined,
  meta?: CourseImageTierMeta,
): CourseImageTier {
  if (meta?.sourceName === "教材库") return "hot"
  return (learnerCount ?? 0) >= COURSE_IMAGE_HOT_MIN_LEARNERS ? "hot" : "cold"
}
