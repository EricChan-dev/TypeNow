import type { Metadata } from "next"
import { StoreClient } from "@/components/home/store/StoreClient"
import { BRAND } from "@/lib/brand"
import "../store/store-market.css"
// 必须在上面的生成样式之后引入：只加层叠上下文，不改任何生成出来的规则
import "../store/store-stacking.css"

/**
 * 单词课 —— 课程广场的「背单词」预筛视图（2026-10-27）。
 *
 * 复用 StoreClient 的卡片网格、搜索与排序，但**把分类整个钉死在「背单词」**：
 *
 *   1. `initialCategoryKey="vocabulary"` 且不再钉子分类 —— 用户要求「只显示
 *      背单词下的内容」。此前钉的是 `school_vocab`（中小学词汇，38 本），
 *      结果考试词表（exam_vocab 56 本）、基础词汇（basic_vocab 15 本）与
 *      实用词汇（practical_vocab 9 本）在单词课里根本见不到，而它们的
 *      内容同样是词汇书。放宽到一级分类后这 118 本都在。
 *   2. `hideFilterBar`：顶上的两级筛选栏是为「整个广场」设计的。分类已经由
 *      本页钉死，留着它既切不走（切走就不是单词课了）又占掉首屏一大块，
 *      用户明确要求去掉。搜索与排序不受影响，仍在。
 *
 * 样式与 /home/store 同源（scripts/extract-store-market-css.py 生成），请勿手改。
 */
export const metadata: Metadata = {
  title: `单词课 - ${BRAND.nameZh}`,
}

export default function VocabPage() {
  return (
    <StoreClient
      title="单词课"
      subtitle="按教材词汇范围、考试词表与实用主题挑一本；单词、音标、例句齐全，听写与跟读一脉打通（非官方授权，非教材原文）"
      initialCategoryKey="vocabulary"
      hideFilterBar
      // 分类钉死后仍然需要「年级 / 教材版本」两个筛选（用户 2026-11 要求）：
      // 单词课里 116 本是教材同步词表、横跨 19 个版本与 9 个年级，没有筛选
      // 只能靠搜索。这两个维度与分类正交，所以不走 hideFilterBar 那条路。
      showVocabFilters
      from="vocab"
    />
  )
}
