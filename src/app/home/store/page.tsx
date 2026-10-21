import type { Metadata } from "next"
import { StoreClient } from "@/components/home/store/StoreClient"
import { BRAND } from "@/lib/brand"
import "./store-market.css"
// 必须在上面的生成样式之后引入：只加层叠上下文，不改任何生成出来的规则
import "./store-stacking.css"

/**
 * 课程广场。
 *
 * 版式 = hero + 搜索框、两级筛选标签、16:9 卡片网格、提示条。样式由
 * scripts/extract-store-market-css.py 生成，收敛在根节点的 `.store-market-page`
 * 下，请勿手改。
 */
export const metadata: Metadata = {
  title: `课程广场 - ${BRAND.nameZh}`,
}

export default function StorePage() {
  return <StoreClient />
}
