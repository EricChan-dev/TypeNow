/**
 * 词典中文释义的「AI 回填」读取口径。
 *
 * 上游 Free Dictionary 的中文释义覆盖很差（大量常用词一条中文都没有，比如 `you`），
 * 所以 `/api/dict/word` 在上游缺中文时会调一次 LLM 补 1–4 条，存进
 * `word_dictionary_cache.web_translations`，形如：
 *
 *   [{ "key": "zh-ai", "value": ["pron. 你", "pron. 你们", "pron. 您"] }]
 *
 * 为什么单独一个模块：这份数据**不止词典卡要用**。单词本（/api/wordbook）也要显示
 * 中文释义 —— 它此前只读了 `translations`（上游），于是「词典卡上有『pron. 你』，
 * 收藏到单词本里却显示『暂无中文释义』」。把读取口径收在一处，新入口只要
 * import 就不会再漏。
 *
 * 纯净模块：不 import 数据库、不 import React。
 */

/** `web_translations` 里标记「这条是 AI 补的」的 key。改它要同步历史数据。 */
export const AI_ZH_KEY = "zh-ai"

/**
 * 从 `web_translations` 里取出 AI 补的中文。
 *
 * 结构是「key/value 数组」而不是纯字符串数组，因为这张表还要装别的前端来源
 * （历史遗留的多来源聚合），只认自己那个 key，别家的一律不碰。
 */
export function readAiChinese(webTranslations: unknown): string[] {
  if (!Array.isArray(webTranslations)) return []
  const hit = (webTranslations as { key?: string; value?: unknown }[]).find(
    (t) => t?.key === AI_ZH_KEY,
  )
  const value = hit?.value
  if (!Array.isArray(value)) return []
  return value.filter((v): v is string => typeof v === "string" && v.trim() !== "")
}
