"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import Link from "next/link"
import { Bell } from "lucide-react"
import { cn } from "@/lib/utils"
import { MimiEmptyState } from "@/components/common/CatBrandMarks"
import { panelPosition } from "@/lib/popover-position"

/**
 * 站内通知铃铛。
 *
 * 为什么先做这个而不是微信模板消息：模板消息要认证服务号、逐类申请、只能发服务
 * 通知、还要求用户关注公众号 —— 为几条"好友注册了 / 提现到账"付出这些不划算。
 * 站内通知零外部依赖，用户打开 App 就能看到。
 *
 * 三个实现约束：
 *   ① 拉取失败**静默**：这个铃铛挂在每个页面侧边栏，网络抖动不该弹红字；
 *   ② 只在**可见时**轮询（`document.visibilityState`），切到后台就停 ——
 *      否则每个标签页每 60 秒一次请求；
 *   ③ 点开面板即全部已读（通知都是"看过就够了"的水钱/关系事件，
 *      逐条已读只会增加操作成本）。
 *
 * ⚠️ 面板必须 **portal 到 body**，不能用 `absolute` 挂在铃铛下：
 *   铃铛在侧边栏底部，而 `.ref-sidebar` 是 `width:200px; overflow:hidden`，
 *   300px 宽的面板会被侧栏裁掉右半边；同时侧栏自己 z-index:30 形成层叠上下文，
 *   面板里的 z-50 只在内部生效，弹窗（同为 z-50、挂在 body）会盖在它上面。
 *   这两条合起来就是用户反馈的「点开通知被遮挡」。portal + fixed 定位可以同时绕开。
 */

interface Notice {
  id: string
  kind: string
  title: string
  body: string
  link: string | null
  read: boolean
  createdAt: string
}

const POLL_MS = 60_000
/** 面板与锚点的间距，以及视口安全边距 */
const PANEL_GAP = 8
const VIEWPORT_PAD = 8
/** 面板宽度：侧栏只有 200px，所以它一定是「溢出」到内容区上的，必须 portal */
const PANEL_WIDTH = 300

type PanelPosition = {
  left: number
  top?: number
  bottom?: number
  width: number
  maxHeight: number
}

export function NoticeBell({ placement = "up" }: { placement?: "up" | "down" }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Notice[]>([])
  const [unread, setUnread] = useState(0)
  /** 面板相对视口的位置（portal 后不能用 CSS 相对锚点定位） */
  const [pos, setPos] = useState<PanelPosition | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  /** 按铃铛的实时矩形算面板位置；夹取逻辑在 lib/popover-position（有单测） */
  const place = useCallback(() => {
    const anchor = rootRef.current
    if (!anchor || typeof window === "undefined") return
    const vv = window.visualViewport
    const viewportWidth = vv?.width ?? window.innerWidth
    const viewportHeight = vv?.height ?? window.innerHeight
    const width = Math.max(200, Math.min(PANEL_WIDTH, viewportWidth - VIEWPORT_PAD * 2))
    const anchorRect = anchor.getBoundingClientRect()
    const availableSpace =
      placement === "up"
        ? anchorRect.top - PANEL_GAP - VIEWPORT_PAD
        : viewportHeight - anchorRect.bottom - PANEL_GAP - VIEWPORT_PAD
    const maxHeight = Math.min(
      420,
      Math.max(160, Math.min(viewportHeight - VIEWPORT_PAD * 2, availableSpace > 160 ? availableSpace : viewportHeight - VIEWPORT_PAD * 2)),
    )
    const computed = panelPosition(
      anchorRect,
      { width: viewportWidth, height: viewportHeight },
      { width, maxHeight, placement, gap: PANEL_GAP, pad: VIEWPORT_PAD },
    )
    setPos({ ...computed, width, maxHeight })
  }, [placement])

  /**
   * 拉取通知。用 promise 链而不是 `async` + 直接调用：
   * `react-hooks/set-state-in-effect` 会把 effect 体内同步调用的
   * "会 setState 的函数"判成级联渲染；把 setState 放进 `.then` 里
   * 就落在异步回调中，规则与直觉一致（同 PartnerDashboard 的写法）。
   * 失败静默 —— 侧边栏组件不该因为网络问题打扰用户。
   */
  const load = useCallback(() => {
    fetch("/api/notices", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((j: { data?: Notice[]; unread?: number } | null) => {
        if (!j) return
        setData(Array.isArray(j.data) ? j.data : [])
        setUnread(typeof j.unread === "number" ? j.unread : 0)
      })
      .catch(() => {
        // 忽略
      })
  }, [])

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      // ② 后台标签页不轮询
      if (typeof document !== "undefined" && document.visibilityState === "visible") load()
    }, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === "visible") load()
    }
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [load])

  // 点外面收起。面板已经 portal 出去，不在 rootRef 里，必须单独判一次
  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      const node = e.target as Node
      if (rootRef.current?.contains(node)) return
      if (panelRef.current?.contains(node)) return
      setOpen(false)
    }
    document.addEventListener("mousedown", onClick)
    return () => document.removeEventListener("mousedown", onClick)
  }, [open])

  // 打开期间跟随滚动/缩放重新定位（capture 才能吃到内部滚动容器的事件）
  useEffect(() => {
    if (!open) return
    const onMove = () => place()
    const vv = window.visualViewport
    window.addEventListener("resize", onMove)
    window.addEventListener("scroll", onMove, true)
    window.addEventListener("orientationchange", onMove)
    vv?.addEventListener("resize", onMove)
    vv?.addEventListener("scroll", onMove)
    return () => {
      window.removeEventListener("resize", onMove)
      window.removeEventListener("scroll", onMove, true)
      window.removeEventListener("orientationchange", onMove)
      vv?.removeEventListener("resize", onMove)
      vv?.removeEventListener("scroll", onMove)
    }
  }, [open, place])

  const toggle = async () => {
    const next = !open
    if (next) place()
    setOpen(next)
    if (next && unread > 0) {
      // ③ 打开即已读
      setUnread(0)
      setData((prev) => prev.map((n) => ({ ...n, read: true })))
      await fetch("/api/notices/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch(() => null)
    }
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-label={unread > 0 ? `通知（${unread} 条未读）` : "通知"}
        className="relative w-9 h-9 rounded-xl flex items-center justify-center text-foreground/60 hover:text-foreground hover:bg-foreground/5 transition-colors"
      >
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-[3px] rounded-full bg-rose-500 text-white text-[10px] font-semibold leading-[15px] text-center">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {/*
        面板 portal 到 body：
        · 侧边栏 `overflow:hidden`（200px 宽）会把 300px 的面板裁掉右半边；
        · 侧栏 z-index:30 自成层叠上下文，面板里的 z-50 压不过挂在 body 上的弹窗。
        fixed + 视口坐标（pos 由 place() 按铃铛矩形算出，clamp 在视口内）同时解决两条。
      */}
      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="通知"
            style={{
              position: "fixed",
              left: pos.left,
              top: pos.top,
              bottom: pos.bottom,
              width: pos.width,
              maxHeight: pos.maxHeight,
            }}
            className="z-50 overflow-y-auto rounded-2xl border border-border bg-card p-2 shadow-2xl"
          >
          <div className="px-2 py-1.5 text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold">
            通知
          </div>
          {data.length === 0 ? (
            <MimiEmptyState
              mood="sleep"
              compact
              title="风平浪静，小咪帮你盯着呢"
              description="暂无新通知"
            />
          ) : (
            <div className="flex flex-col">
              {data.map((n) => {
                const item = (
                  <div
                    className={cn(
                      "px-2 py-2 rounded-xl transition-colors",
                      n.link ? "hover:bg-foreground/5" : "",
                      n.read ? "" : "bg-foreground/[0.04]",
                    )}
                  >
                    <div className="flex items-start gap-1.5">
                      {!n.read && (
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-foreground/90">{n.title}</div>
                        <div className="text-[12px] text-muted-foreground leading-snug mt-0.5 break-words">
                          {n.body}
                        </div>
                        <div className="text-[10px] text-muted-foreground/50 mt-1">
                          {new Date(n.createdAt).toLocaleString("zh-CN", {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </div>
                    </div>
                  </div>
                )
                return n.link ? (
                  <Link key={n.id} href={n.link} onClick={() => setOpen(false)}>
                    {item}
                  </Link>
                ) : (
                  <div key={n.id}>{item}</div>
                )
              })}
            </div>
          )}
          </div>,
          document.body,
        )}
    </div>
  )
}
