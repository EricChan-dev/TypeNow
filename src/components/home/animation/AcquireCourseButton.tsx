"use client"

import { useEffect, useState } from "react"
import { Check, Plus } from "lucide-react"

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
    const wantAcquire = !acquired
    if (!wantAcquire && !window.confirm("确定要把这门课从「我的课程」里移除吗？")) return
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

  return (
    <>
      <button
        type="button"
        className={`anim-acquire${acquired ? " on" : ""}`}
        onClick={toggle}
        disabled={busy}
        aria-pressed={acquired}
        title={acquired ? "点击从「我的课程」移除" : "加入后可以在「我的课程」里找到它"}
      >
        {/* 与 StartPracticeButton 同一套图标包装：`.course-actions button i` 的对齐规则落在 i 上 */}
        <i style={{ display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
          {acquired ? <Check size={14} /> : <Plus size={14} />}
        </i>
        {busy ? "处理中…" : acquired ? "已加入我的课程库" : "加入我的课程库"}
      </button>
      {notice ? <span className="anim-acquire-note">{notice}</span> : null}
    </>
  )
}
