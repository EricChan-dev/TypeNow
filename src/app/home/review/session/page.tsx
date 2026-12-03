import { redirect } from "next/navigation"
import { getCurrentUser } from "@/lib/auth/user"
import { DictationPractice } from "@/components/home/learn/DictationPractice"
import { OrientationHint } from "@/components/home/learn/OrientationHint"

/*
  复习作答页（错题本 / 收藏的句子）。

  2026-11 用户要求：「错题本、收藏的句子单词复习功能采用现有的练习页，
  而不是单独的练习页」。所以这里不再渲染独立的 `ReviewClient`（601 行、
  自己一套判题/音效/键盘处理），而是**直接挂练习页组件**，只是把它切到
  复习数据源（`reviewMode`）：句子来自 `/api/review/queue`，答对时按错误数
  折算 SM-2 评级回写 `/api/review/complete`。

  为什么复用：两个页面各自维护判题、音效、设置、快捷键已经漂过一次
  （复习页不认练习设置、音效参数维护两份）。复用的是外壳 + 判题 + 设置，
  真正不同的只有「句子从哪来」和「交卷交到哪」。

  CSS 必须与 `/home/learn/[courseId]` 引入同一批：`practice.css` 是抽取产物，
  选择器全部收敛在 `.practice-shell` 下，少引一份就是「整页无样式裸控件」。
  顺序也必须与练习页一致（`practice-ui-tuning.css` 是覆盖层，必须排在
  `practice.css` 之后）。
*/
import "../../learn/practice.css"
import "../../learn/practice-fonts.css"
import "../../learn/practice-settings-panel.css"
import "../../learn/mode-switcher.css"
import "../../learn/fingering-practice.css"
import "../../learn/practice-keyboard.css"
import "../../learn/practice-ui-tuning.css"
import "../../learn/practice-faq.css"
import "../../learn/practice-loading.css"
import "../../learn/exit-practice-modal.css"
import "../../learn/practice-soft-theme.css"
import "../../learn/practice-chroma-safe.css"

interface ReviewSessionSearchParams {
  courseId?: string | string[]
  lessonId?: string | string[]
  /** 错题本多选「复习选中」带过来的原句 id（逗号分隔）。 */
  ids?: string | string[]
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value
}

export default async function ReviewSessionPage({
  searchParams,
}: {
  searchParams: Promise<ReviewSessionSearchParams>
}) {
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  const params = await searchParams

  // 复习作答页同为 fixed inset-0 沉浸页：手机/pad 竖屏同样提示转横屏。
  return (
    <>
      <DictationPractice
        // 复习队列可按课程/课节收窄，两个参数都可选（不传 = 全库待复习）。
        // prop 类型要求 string，用空串表达「不限定」—— 组件只在非空时才把它
        // 拼进 query（见取句 effect 的 review 分支）。
        courseId={firstParam(params.courseId) ?? ""}
        lessonId={firstParam(params.lessonId) ?? ""}
        reviewSentenceIds={firstParam(params.ids) ?? ""}
        reviewMode
      />
      <OrientationHint />
    </>
  )
}
