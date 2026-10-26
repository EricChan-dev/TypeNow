"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { PlayCircle, ArrowRight } from "lucide-react"
import { FREE_TIER_DAILY_LABEL } from "@/lib/free-time"
import { DEFAULT_PRACTICE_MODE } from "@/lib/practice-mode"
import { trackStarterStart } from "@/lib/analytics"
import type { StarterCourse } from "@/lib/starter-course"

/**
 * 零练习新用户的「开始第一课」主卡片。
 *
 * ── 为什么需要它（不要因为"首页已经够挤了"删掉它）─────────────────────────
 *
 * 2026-10 的数据：78% 的注册用户一句都没练过。排查结论不是内容问题 ——
 * 首页原有的两个练习链接（RecentCourses 的「继续」与「继续学」）**都要求
 * 用户已经有练习记录**才渲染。也就是说零练习用户的首页上没有任何一条通往
 * 练习页的路径，真实路径要绕「我的课程 → 空态 → 课程广场 → 从 762 门课里
 * 自己挑 → 课程详情 → 加入课程 → 选模式」六步。
 *
 * 这张卡把「挑哪门课」从用户头上拿走，一步直达练习页。
 *
 * ── 三条设计约束 ────────────────────────────────────────────────────────────
 *
 * ① **只在真的零练习时渲染**（判断在 HomeClient，用 stats.totalSentences）。
 *    一旦练过一句就自动消失 —— 不需要"已读"状态，也不需要本地存储。
 * ② **接口拿不到课就整体不渲染**，不降级成「去课程广场」的按钮：
 *    那个入口课程广场自己已经在空态里给了，重复出现只会稀释主按钮。
 * ③ **默认听写模式**：ModeSelectModal 里听写自带的标签就是「新手推荐」，
 *    且它不需要麦克风权限（口语模式一进来就弹权限申请会直接劝退）。
 */
export function StarterCard() {
  const [course, setCourse] = useState<StarterCourse | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    // 卸载后不再 setState：这个组件会因为会员信息刷新而重挂载，
    // 请求还没回来就被卸载是常态，不是异常。
    let alive = true
    ;(async () => {
      try {
        const res = await fetch("/api/home/starter")
        if (!res.ok) return
        const data = await res.json()
        if (alive) setCourse(data?.course ?? null)
      } catch {
        /* 推荐课拿不到就整卡不渲染，首页其它区块照常可用 */
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  // 加载中什么都不占位：先画一个空盒子再把它换成卡片，会让首屏往下跳一次
  if (loading) return null
  if (!course?.lessonId) return null

  const href = `/home/learn/${course.courseId}?lesson=${course.lessonId}&mode=${DEFAULT_PRACTICE_MODE}`

  return (
    <div className="ref-bgwhite starter-card">
      <div className="starter-card-main">
        <div className="starter-card-icon">
          <PlayCircle />
        </div>
        <div className="starter-card-text">
          <h2>从第一句开始</h2>
          <p className="starter-course">
            新手推荐 · {course.courseTitle}
            {course.lessonTitle ? ` / ${course.lessonTitle}` : ""}
          </p>
          <p className="starter-hint">
            {FREE_TIER_DAILY_LABEL}免费练，全站课程完整可用，不需要先选课
          </p>
        </div>
      </div>
      <div className="starter-card-actions">
        <Link
          href={href}
          className="starter-start-btn"
          onClick={() => trackStarterStart("starter_card", course.courseId, course.lessonId!)}
        >
          开始第一课
          <ArrowRight />
        </Link>
        {/* 次要入口：想自己挑的人不该被这张卡挡住。视觉权重刻意低于主按钮。 */}
        <Link href="/home/store" className="starter-browse-link">
          自己挑一门
        </Link>
      </div>
    </div>
  )
}
