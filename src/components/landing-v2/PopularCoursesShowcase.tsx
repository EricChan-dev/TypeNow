"use client"

import { useEffect, useState } from "react"
import { AuthLink } from "@/components/layout/AuthLink"
import {
  AUDIENCE_TRACKS,
  type AudienceTrackId,
  type PopularCourseCard,
} from "@/lib/landing-popular-courses-meta"

export const AUDIENCE_SELECT_EVENT = "typenow:select-audience"

/**
 * 首屏左栏三类人群快捷分流胶囊：点击后平滑滚到 #courses 并切到对应人群课表。
 */
export function HeroAudiencePills() {
  function jumpToTrack(trackId: AudienceTrackId) {
    window.dispatchEvent(new CustomEvent(AUDIENCE_SELECT_EVENT, { detail: trackId }))
    const el = document.getElementById("courses")
    el?.scrollIntoView({ behavior: "smooth", block: "start" })
  }

  return (
    <div className="lv2-audience-pills" aria-label="按人群快速查看课程">
      {AUDIENCE_TRACKS.map((t) => (
        <button
          key={t.id}
          type="button"
          className="lv2-audience-pill"
          onClick={() => jumpToTrack(t.id)}
        >
          <span aria-hidden>{t.emoji}</span>
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * 落地页 #courses 真实热门课封面展区（按三类核心人群切换）。
 *
 * 用户明确要求：不开放未登录直接进课试练，点击任意课程卡片直接走 AuthLink 登录分流
 * （未登录跳转 /login，已登录进入学习中心）。
 */
export function PopularCoursesShowcase({
  coursesByTrack,
}: {
  coursesByTrack: Record<AudienceTrackId, readonly PopularCourseCard[]>
}) {
  const [track, setTrack] = useState<AudienceTrackId>("school")
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({})

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<AudienceTrackId>
      if (custom.detail && custom.detail in coursesByTrack) {
        setTrack(custom.detail)
      }
    }
    window.addEventListener(AUDIENCE_SELECT_EVENT, handler)
    return () => window.removeEventListener(AUDIENCE_SELECT_EVENT, handler)
  }, [coursesByTrack])

  const activeMeta = AUDIENCE_TRACKS.find((t) => t.id === track) ?? AUDIENCE_TRACKS[0]
  const list = coursesByTrack[track] ?? coursesByTrack.school

  return (
    <div className="lv2-pop-wrap">
      <div className="lv2-pop-head">
        <div className="lv2-pop-tabs" role="tablist" aria-label="按学习目标选课">
          {AUDIENCE_TRACKS.map((t) => {
            const on = t.id === track
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                className={`lv2-pop-tab${on ? " is-on" : ""}`}
                onClick={() => setTrack(t.id)}
              >
                <span aria-hidden>{t.emoji}</span>
                <span>{t.label}</span>
              </button>
            )
          })}
        </div>
        <p className="lv2-pop-sub">🐾 {activeMeta.subtitle}</p>
      </div>

      <div className="lv2-pop-grid">
        {list.map((course) => {
          const imgFailed = !!brokenIds[course.id]
          return (
            <AuthLink
              key={course.id}
              className="lv2-pop-card"
              cta="landing_popular_course_card"
            >
              <div
                className="lv2-pop-cover"
                style={{ background: course.fallbackGradient }}
              >
                {!imgFailed ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={course.coverUrl}
                    alt={course.title}
                    loading="lazy"
                    decoding="async"
                    onError={() =>
                      setBrokenIds((prev) => ({ ...prev, [course.id]: true }))
                    }
                  />
                ) : (
                  <span className="lv2-pop-cover-fallback">{course.title}</span>
                )}
                <span className="lv2-pop-badge">{course.tag}</span>
              </div>
              <div className="lv2-pop-body">
                <strong className="lv2-pop-title">{course.title}</strong>
                <span className="lv2-pop-meta">{course.meta}</span>
                <span className="lv2-pop-action">登录立即开练 →</span>
              </div>
            </AuthLink>
          )
        })}
      </div>
    </div>
  )
}
