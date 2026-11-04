"use client"

/**
 * 首页区块包 2：最近学习
 *
 * 2026-11 合并：原来的「📒 词汇学习」和「最近课程」两张卡合成一张「📖 最近学习」——
 *  · 两张卡的内容本来就是同一件事（我最近在学什么），分开摆只是把待复习数和
 *    最近练习记录各切一半，右栏还多占一格高度；
 *  · 「词汇学习」的空态按钮指向 /home/study-plan，而学习计划已经下架，必须去掉。
 * 现在：最近练习记录（按课程去重，最多 3 条）+ 待复习数 + 一个继续练习入口。
 *
 * 展示层取舍（不影响功能）：
 * - 旧版 ≤768px 专用 .membership-mobile-stats / .membership-mobile-checkin 是把打卡
 *   并进会员卡的临时方案；首页已有独立的「今日打卡」并排卡（HomeClientA 的 .ha-duo）。
 * - 不渲染假的「课程进度百分比」——后端只给最近练习课时与相对时间，没有课程级完成度。
 */

import Link from "next/link"
import { useMemo } from "react"
import { ChevronRight } from "lucide-react"
import { relativeTime, type StatsData } from "@/components/home/home-a-utils"

/** 课卡封面 emoji —— 按课程标题关键词取，保证同一门课图标固定 */
function coverOf(title: string): string {
  if (/音标|发音|音素/.test(title)) return "🔤"
  if (/单词|词汇/.test(title)) return "📖"
  if (/语法|句型/.test(title)) return "✏️"
  if (/口语|跟读|对话/.test(title)) return "🎙️"
  return "📘"
}

export function RecentStudyA({
  recentPractices,
  lastStudied,
  pendingReviews,
}: {
  recentPractices: StatsData["recentPractices"]
  lastStudied: StatsData["lastStudied"]
  pendingReviews: number
}) {
  // 后端已按 (courseId, lessonId) 去重并保持时间倒序；这里再按课程收一次，
  // 同一课的多个课时只占一格。
  const items = useMemo(() => {
    const seen = new Set<string>()
    return recentPractices
      .filter((p) => {
        if (seen.has(p.courseId)) return false
        seen.add(p.courseId)
        return true
      })
      .slice(0, 3)
  }, [recentPractices])

  const continueHref = lastStudied
    ? `/home/learn/${lastStudied.courseId}?lesson=${lastStudied.lessonId}`
    : "/home/store"

  return (
    <div className="hac-recent">
      <div className="hac-recent-head">
        <h5>📖 最近学习</h5>
        <Link href="/home/store" className="hac-recent-more">
          课程广场
          <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="hac-recent-empty">
          <p>还没有练习记录</p>
          <Link href="/home/store" className="hac-btn hac-btn--orange">
            去挑课程
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      ) : (
        <>
          <ul className="hac-recent-list">
            {items.map((p) => (
              <li key={`${p.courseId}-${p.lessonId}`}>
                <Link
                  href={`/home/learn/${p.courseId}?lesson=${p.lessonId}`}
                  className="hac-recent-row"
                >
                  <span className="hac-recent-cover">{coverOf(p.courseTitle)}</span>
                  <span className="hac-recent-txt">
                    <b>{p.courseTitle}</b>
                    <em>
                      {p.lessonTitle} · {relativeTime(p.studiedAt)}
                    </em>
                  </span>
                  <ChevronRight className="hac-recent-arrow" />
                </Link>
              </li>
            ))}
          </ul>

          <div className="hac-recent-foot">
            <span className="hac-recent-pending">
              待复习 <b>{pendingReviews}</b> 项
            </span>
            <Link href={continueHref} className="hac-btn hac-btn--orange hac-recent-go">
              继续练习
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </>
      )}
    </div>
  )
}
