import type { Metadata } from "next"
import { StoreClient } from "@/components/home/store/StoreClient"
import { BRAND } from "@/lib/brand"
import "../store/store-market.css"
// 必须在上面的生成样式之后引入：只加层叠上下文，不改任何生成出来的规则
import "../store/store-stacking.css"

/**
 * 单词仓库 —— 课程广场的「背单词」预筛视图（2026-10-27）。
 *
 * 侧边栏「单词仓库」入口直达这里：复用 StoreClient 整个货架（搜索/排序/
 * 两级筛选/卡片网格），只把初始分类钉在 背单词→中小学词汇（PEP 3-6 年级
 * 8 本单词书在这里，按最热门排最前），标签仍可自由切换到其他分类。
 * 样式与 /home/store 同源（scripts/extract-store-market-css.py 生成），
 * 请勿手改。
 */
export const metadata: Metadata = {
  title: `单词仓库 - ${BRAND.nameZh}`,
}

export default function VocabPage() {
  return (
    <StoreClient
      title="单词仓库"
      subtitle="教材同步词汇书，单词、音标、例句齐全，听写与跟读一脉打通"
      initialCategoryKey="vocabulary"
      initialSubCategoryKey="school_vocab"
    />
  )
}
