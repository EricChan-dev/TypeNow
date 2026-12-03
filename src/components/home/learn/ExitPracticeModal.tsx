"use client"

/**
 * 练习页的「退出」弹窗 —— 句子课与视频课共用。
 *
 * 2026-11 用户要求：点退出不再直接跳走，而是给四个去处：
 *   返回首页 / 返回课程详情页 / 上一课 / 下一课
 *
 * 为什么值得单独做一个弹窗，而不是在按钮上挂个下拉：
 *   练习页是全屏沉浸层（句子课靠 `position: fixed` 的壳、视频课整块 fixed），
 *   退出去意味着**丢掉这一屏的全部状态**（敲了一半的句子、播放位置、录音）。
 *   一个误触就回到详情页的代价太高，所以退出这一步要显式确认，并且顺手把
 *   「其实我只是想换一集」这个最常见的真实意图做成一等入口。
 *
 * 为什么按「整页跳转」而不是客户端路由：
 *   两个练习页都是按课时初始化的状态机（`DictationPractice` 的 timer/queue、
 *   视频课的播放器与断点续看），换课时能干净重建的唯一保证就是重新挂载；
 *   而且换课要带 `?lesson=&mode=`，整页跳转顺带把这些参数交给服务端渲染。
 *
 * 课时列表在**打开弹窗时**才拉（`/api/courses/[id]/lessons`，已缓存到 ref），
 * 不在练习页首屏多打一次请求 —— 绝大多数练习根本不会退出。
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { ChevronLeft, ChevronRight, Home, ListOrdered } from "lucide-react"

interface LessonRow {
  id: string
  title: string | null
}

export interface ExitPracticeModalProps {
  open: boolean
  onClose: () => void
  courseId: string
  lessonId: string
  /** 句子课 = /home/learn，视频课 = /home/animation */
  kind: "sentence" | "video"
  /** 当前模式名（`dictation` / `c2e` / `watch`…）。换课时原样带过去。 */
  mode?: string
  /** 视频课的模式来自另一套枚举，但都只是 URL 上的字符串，这里一视同仁。 */
}

export function ExitPracticeModal({
  open,
  onClose,
  courseId,
  lessonId,
  kind,
  mode,
}: ExitPracticeModalProps) {
  const [lessons, setLessons] = useState<LessonRow[] | null>(null)
  const [failed, setFailed] = useState(false)
  /** 拉过一次就不再拉：用户可能在一次练习里开关好几次弹窗。 */
  const fetchedRef = useRef(false)
  const [retryToken, setRetryToken] = useState(0)

  // 课时列表（上一课 / 下一课要用）
  useEffect(() => {
    if (!open || fetchedRef.current) return
    fetchedRef.current = true
    let alive = true
    fetch(`/api/courses/${encodeURIComponent(courseId)}/lessons`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((json: { data?: LessonRow[] }) => {
        if (!alive) return
        setFailed(false)
        setLessons((json.data ?? []).map((l) => ({ id: l.id, title: l.title })))
      })
      .catch(() => {
        // 拉取失败重置标记，允许下次打开或点击重试
        fetchedRef.current = false
        if (alive) setFailed(true)
      })
    return () => {
      alive = false
    }
  }, [open, courseId, retryToken])

  const retryFetchLessons = useCallback(() => {
    fetchedRef.current = false
    setFailed(false)
    setLessons(null)
    setRetryToken((n) => n + 1)
  }, [])

  // Esc 关闭 + 打开期间锁背景滚动
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        onClose()
        return
      }
      // 弹窗打开期间不让练习页的全局快捷键（空格播放/暂停、Enter 提交、←/→ 切句）
      // 在背后生效：用户此刻在「决定去哪儿」，不是在做题。
      // 对话框内部的按钮要靠 Enter/Space 激活，所以放行它们自己的目标元素。
      const el = e.target as HTMLElement | null
      if (el?.closest(".xpm-dialog")) return
      e.stopPropagation()
    }
    document.addEventListener("keydown", onKey, true)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.removeEventListener("keydown", onKey, true)
      document.body.style.overflow = prevOverflow
    }
  }, [open, onClose])

  const go = useCallback((href: string) => {
    // 整页跳转：见文件头「为什么按整页跳转」。练习页的状态机也随之干净重建。
    window.location.href = href
  }, [])

  const detailHref = kind === "video" ? `/home/animation/${courseId}` : `/home/courses/${courseId}`
  const practiceHref = useCallback(
    (id: string) => {
      const base = kind === "video" ? `/home/animation/${courseId}` : `/home/learn/${courseId}`
      const params = new URLSearchParams({ lesson: id })
      if (mode) params.set("mode", mode)
      return `${base}?${params.toString()}`
    },
    [courseId, kind, mode],
  )

  // 未打开时什么都不渲染（SSR 也就不会碰 document）。
  if (!open || typeof document === "undefined") return null

  /*
    传送到练习壳里（而不是 body）：两页的主题变量 / `data-theme` 都挂在
    `.practice-shell` 上，挂 body 会丢掉浅色主题那套覆盖。
    这里直接在渲染期取，不放进 state+effect —— 目标元素是本组件挂载后才可能
    变化的，而组件只可能从练习壳**内部**的按钮点开，取到的必然是最外层那个壳；
    用 effect 反而要多一次渲染（`react-hooks/set-state-in-effect`）。
  */
  const portalEl =
    (document.querySelector(".practice-shell") as HTMLElement | null) ?? document.body

  const idx = lessons ? lessons.findIndex((l) => l.id === lessonId) : -1
  const prev = lessons && idx > 0 ? lessons[idx - 1] : null
  const next = lessons && idx >= 0 && idx < lessons.length - 1 ? lessons[idx + 1] : null
  // 列表还没回来时不要一闪「上一课不可用」：给个「读取中」的旁白即可。
  const navLoading = lessons === null && !failed

  return createPortal(
    <div
      className="xpm-overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="xpm-dialog" role="dialog" aria-modal="true" aria-label="退出练习">
        <div className="xpm-head">
          <span className="xpm-title">退出练习</span>
          <button type="button" className="xpm-close" onClick={onClose} aria-label="继续练习">
            继续练习
          </button>
        </div>

        <div className="xpm-list">
          <button type="button" className="xpm-item" onClick={() => go("/home")}>
            <span className="xpm-ico" aria-hidden>
              <Home size={17} strokeWidth={1.9} />
            </span>
            <span className="xpm-main">
              <b>返回首页</b>
              <span className="xpm-sub">回到喵学未来首页</span>
            </span>
          </button>

          <button type="button" className="xpm-item" onClick={() => go(detailHref)}>
            <span className="xpm-ico" aria-hidden>
              <ListOrdered size={17} strokeWidth={1.9} />
            </span>
            <span className="xpm-main">
              <b>返回课程详情</b>
              <span className="xpm-sub">看这门课的目录与进度</span>
            </span>
          </button>

          <button
            type="button"
            className="xpm-item"
            disabled={!prev && !failed}
            onClick={() => {
              if (failed) {
                retryFetchLessons()
                return
              }
              if (prev) go(practiceHref(prev.id))
            }}
          >
            <span className="xpm-ico" aria-hidden>
              <ChevronLeft size={17} strokeWidth={1.9} />
            </span>
            <span className="xpm-main">
              <b>上一课</b>
              <span className="xpm-sub">
                {navLoading ? "正在读取课时…" : failed ? "加载失败，点击重试" : (prev?.title ?? "已经是第一课")}
              </span>
            </span>
          </button>

          <button
            type="button"
            className="xpm-item"
            disabled={!next && !failed}
            onClick={() => {
              if (failed) {
                retryFetchLessons()
                return
              }
              if (next) go(practiceHref(next.id))
            }}
          >
            <span className="xpm-ico" aria-hidden>
              <ChevronRight size={17} strokeWidth={1.9} />
            </span>
            <span className="xpm-main">
              <b>下一课</b>
              <span className="xpm-sub">
                {navLoading ? "正在读取课时…" : failed ? "加载失败，点击重试" : (next?.title ?? "已经是最后一课")}
              </span>
            </span>
          </button>
        </div>

        <p className="xpm-foot">练习进度会在下次进入时接着上次的位置</p>
      </div>
    </div>,
    portalEl,
  )
}
