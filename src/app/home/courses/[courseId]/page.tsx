import "../course-detail.css"
// 手写覆盖层（「已练 N 次」等本仓新增的样式）：必须排在 course-detail.css 之后
// —— 那份是抽取生成物、文件头写着「请勿手改」。
import "../course-detail-tuning.css"
// 「选择练习模式」弹窗（进入学习前选模式）：样式手写族，选择器收敛在
// .msm-* 下，只被 CourseDetailClient 里的 ModeSelectModal 用到。
import "../mode-select-modal.css"
import { CourseDetailClient } from "@/components/home/courses/CourseDetailClient"
import type { Metadata } from "next"

/**
 * 「我的课程」详情页一律 noindex。
 *
 * 这里同时服务官方课与会员投稿课（`courses.source='user'`），而按设计稿 §9.2，
 * 投稿课**默认不进 sitemap、不被搜索引擎收录**。这个页面本来就在 `/home` 下、
 * robots.txt 已 Disallow，noindex 是第二道闸 —— 爬虫拿到外链直接访问时（robots
 * 只约束爬取路径，不约束"别人贴的链接"）也拿不到索引。
 *
 * 没有按 `source` 逐课判定：本页面是客户端组件，服务端拿不到 courseId 之外的东西；
 * 而 /home/* 本来就是登录后的私有区，整段 noindex 不会损失任何有意的 SEO。
 * sitemap 里也从来没有课程 URL（见 app/sitemap.ts 的说明）。
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
}

/**
 * 我的课程 · 课程详情页。
 *
 * 练习页的「返回」一直指向这里（DictationPractice.tsx 的 goBack：
 * `/home/courses/${courseId}`），在本路由落地前那是个 404 —— 本页同时修掉它。
 * 商城详情 /home/store/[courseId] 是另一条产品线（发现→获取），保持不动。
 */
export default async function MyCourseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ courseId: string }>
  searchParams: Promise<{ from?: string | string[] }>
}) {
  const { courseId } = await params
  const { from } = await searchParams
  return <CourseDetailClient courseId={courseId} from={from} />
}
