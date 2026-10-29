import "../course-detail.css"
// 手写覆盖层（「已练 N 次」等本仓新增的样式）：必须排在 course-detail.css 之后
// —— 那份是抽取生成物、文件头写着「请勿手改」。
import "../course-detail-tuning.css"
// 「选择练习模式」弹窗（进入学习前选模式）：样式手写族，选择器收敛在
// .msm-* 下，只被 CourseDetailClient 里的 ModeSelectModal 用到。
import "../mode-select-modal.css"
import { CourseDetailClient } from "@/components/home/courses/CourseDetailClient"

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
