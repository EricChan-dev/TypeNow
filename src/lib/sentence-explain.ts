/**
 * 学员侧「AI 句子讲解」的展示清单与文案。
 *
 * 从组件里拆出来：vitest 是 node 环境跑不了 .tsx，
 * 字段清单/文案放这里才能被直接单测（组件侧用源码断言兜住引用关系）。
 */
import type { SentenceKnowledge } from "@/types/course"

/** 7 段讲解的渲染顺序与中文标签；标签与管理端 Drawer 同源并补「英文解释」 */
export const EXPLAIN_FIELDS: Array<{ key: keyof SentenceKnowledge; label: string }> = [
  { key: "chineseExplanation", label: "中文解释" },
  { key: "englishExplanation", label: "英文解释" },
  { key: "wordAnnotations", label: "单词注解" },
  { key: "grammarAnalysis", label: "语法分析" },
  { key: "cultureNotes", label: "文化背景" },
  { key: "usageScenarios", label: "使用场景" },
  { key: "relatedExamples", label: "相关例句" },
]

/** 首次实时生成的等待文案（缓存命中时一闪而过） */
export const LOADING_COPY = "首次生成讲解中，约 5–15 秒…"
