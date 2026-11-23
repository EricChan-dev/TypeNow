"use client"

import { useEffect, useState } from "react"
import { Sparkles } from "lucide-react"

/**
 * 视频跟练课详情页的「课程简介」区块（与句子课详情页同构）。
 *
 * 为什么要这一块：
 *   句子课详情页（CourseDetailClient.tsx）在 hero 和课程目录之间夹着
 *   `.ai-intro-section`，视频课原来没有，于是它的详情页从上到下只有
 *   「封面 → 目录」，比句子课空一大截。用户 2026-11 的要求是「ui 类似
 *   句子课程的详情页」，这里直接复用同一份 course-detail.css 里的
 *   `.ai-intro-section` 样式和同一个接口，而不是另写一套。
 *
 * 为什么走 /api/courses/[id]/ai-intro 而不是服务端查库：
 *   那个接口是「一课一行」的全站共享缓存（course_ai_meta），首次生成要十几秒，
 *   由前端用「正在生成课程简介…」占位承接，生成完落库、之后所有用户秒开。
 *   详情页是 force-dynamic 的服务端组件，如果在服务端等 LLM，首屏就会被拖到
 *   十几秒——这正是句子课当年把它放前端的同一个理由。
 *
 * 失败/未生成 → 整块收起（status = hidden），不占版面、不弹错，和句子课一致。
 * 未登录同样收起：接口被 withAiQuota 打回 401，而详情页本身是公开的。
 */
type IntroState = { status: "loading" | "ready" | "hidden"; text?: string }

export function AnimationCourseIntro({ courseId }: { courseId: string }) {
  const [intro, setIntro] = useState<IntroState>({ status: "loading" })

  useEffect(() => {
    let cancelled = false
    fetch(`/api/courses/${courseId}/ai-intro`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        return (await r.json()) as { intro: string }
      })
      .then((json) => {
        if (!cancelled) setIntro({ status: "ready", text: json.intro })
      })
      .catch(() => {
        if (!cancelled) setIntro({ status: "hidden" })
      })
    return () => {
      cancelled = true
    }
  }, [courseId])

  if (intro.status === "hidden") return null

  return (
    <div className="ai-intro-section">
      <h5>
        <i>
          <Sparkles size={20} />
        </i>
        课程简介
      </h5>
      {intro.status === "loading" ? (
        <p className="ai-intro-loading">正在生成课程简介…</p>
      ) : (
        <>
          {(intro.text ?? "")
            .split("\n")
            .filter(Boolean)
            .map((para, pIdx) => (
              <p key={pIdx}>{para}</p>
            ))}
          {/* 依《人工智能生成合成内容标识办法》显式标注 AI 生成；
              同时保留「仅供参考」，避免被当成教材原文或权威结论。 */}
          <p className="ai-intro-note">以上简介由 AI 生成，仅供参考</p>
        </>
      )}
    </div>
  )
}
