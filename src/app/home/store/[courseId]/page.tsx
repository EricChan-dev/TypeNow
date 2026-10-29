import "../market-course-detail.css"
// 课节 AI 区块（语法点/复杂度）：手写补充样式
import "../market-lesson-ai.css"
import { CourseDetailClient } from "@/components/home/store/CourseDetailClient"

/**
 * 课程市场 · 课程详情页。
 *
 * 页面级样式是生成物（scripts/extract-market-course-css.py，选择器收敛在
 * .course-market-detail 下），在这里整页引入；组件见 CourseDetailClient.tsx。
 */
export default async function CourseDetailPage({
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
