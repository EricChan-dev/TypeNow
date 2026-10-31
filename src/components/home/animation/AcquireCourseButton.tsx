"use client"

import { useEffect, useState } from "react"
import { Plus, Trash2 } from "lucide-react"

/**
 * 视频跟练课详情页的「加入我的课程库」开关。
 *
 * 为什么需要它（2026-11 用户要求「视频课和正常课程一样，也可以出现在我的课程里」）：
 * 「我的课程」列表按 `已获取 ∪ 已练习过` 算，但视频课的练习**不落库**
 * （视频进度单位是秒，`AnimationPractice` 只读不写），所以视频课永远不会
 * 因为「练过」而进列表，只能靠「已获取」这一条路。句子课在商城详情页有
 * 加入课程库的按钮，视频课原来没有，于是它永远进不了「我的课程」。
 *
 * 初始态走 GET `/api/user/acquired-courses`（返回全部 courseId，前端只判断在不在）。
 * 不在服务端读，是因为详情页是 force-dynamic 的服务端组件、只查课程表；
 * 为了一个按钮多一次鉴权查库不值得，客户端拉一次几十字节的 id 列表更省。
 *
 * 未登录会被接口打回 401：这时按「未加入」渲染，点了会提示去登录，
 * 不阻断浏览（详情页本身是公开的）。
 */
export function AcquireCourseButton({ courseId }: { courseId: string }) {
  /** null = 还没问过接口，先不渲染，避免先闪一下「加入」再跳成「已加入」 */
  const [acquired, setAcquired] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState("")

  useEffect(() => {
    let alive = true
    fetch("/api/user/acquired-courses")
      .then(async (r) => (r.ok ? ((await r.json()) as { ids?: unknown }) : null))
      .then((json) => {
        if (!alive) return
        const ids = json && Array.isArray(json.ids) ? (json.ids as string[]) : null
        // 401 / 网络失败：当作「未加入」，按钮仍可点（点了会提示登录）
        setAcquired(ids ? ids.includes(courseId) : false)
      })
      .catch(() => {
        if (alive) setAcquired(false)
      })
    return () => {
      alive = false
    }
  }, [courseId])

  const toggle = async () => {
    if (busy || acquired === null) return
    // 2026-11 用户要求与句子课详情页一致：已加入时就直接是「移除课程」，
    // 点一下即移除（那边也没有二次确认，见 CourseDetailClient 的 btn-unenroll）。
    const wantAcquire = !acquired
    setBusy(true)
    setNotice("")
    try {
      const res = await fetch("/api/user/acquired-courses", {
        method: wantAcquire ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ courseId }),
      })
      if (res.ok) {
        setAcquired(wantAcquire)
      } else if (res.status === 401) {
        setNotice("登录后才能加入课程库")
      } else {
        setNotice(wantAcquire ? "加入失败，请稍后重试" : "移除失败，请稍后重试")
      }
    } catch {
      setNotice("网络异常，请稍后重试")
    } finally {
      setBusy(false)
    }
  }

  if (acquired === null) return null

  // 已加入 → 直接给「移除课程」，样式/文案与句子课详情页的 `.btn-unenroll` 对齐
  // （两个详情页共用 course-detail.css，用同一个类名才不会两套观感）。
  if (acquired) {
    return (
      <>
        <button
          type="button"
          className="btn-unenroll"
          onClick={toggle}
          disabled={busy}
          aria-pressed
          title="从「我的课程」里移除这门课"
        >
          <i style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            <Trash2 size={16} />
          </i>
          {busy ? "处理中…" : "移除课程"}
        </button>
        {notice ? <span className="anim-acquire-note">{notice}</span> : null}
      </>
    )
  }

  return (
    <>
      <button
        type="button"
        className="anim-acquire"
        onClick={toggle}
        disabled={busy}
        aria-pressed={false}
        title="加入后可以在「我的课程」里找到它"
      >
        {/* 与 StartPracticeButton 同一套图标包装：`.course-actions button i` 的对齐规则落在 i 上 */}
        <i style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
          <Plus size={14} />
        </i>
        {busy ? "处理中…" : "加入我的课程库"}
      </button>
      {notice ? <span className="anim-acquire-note">{notice}</span> : null}
    </>
  )
}
