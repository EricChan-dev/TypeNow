"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Bell } from "lucide-react"
import { cn } from "@/lib/utils"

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

export function NoticeBell({ placement = "up" }: { placement?: "up" | "down" }) {
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Notice[]>([])
  const [unread, setUnread] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)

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

  // 点外面收起
  useEffect(() => {
    if (!open) return
    const onClick = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onClick)
    return () => document.removeEventListener("mousedown", onClick)
  }, [open])

  const toggle = async () => {
    const next = !open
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

      {open && (
        <div
          className={cn(
            "absolute left-0 z-50 w-[300px] max-h-[420px] overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl p-2",
            // up（默认）：侧边栏/抽屉里铃铛在屏幕下部，弹层向上开；
            // down：手机端「我的」抽屉头部在屏幕顶部，必须向下开否则被视口裁掉。
            placement === "up" ? "bottom-12" : "top-12",
          )}
        >
          <div className="px-2 py-1.5 text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold">
            通知
          </div>
          {data.length === 0 ? (
            <p className="px-2 py-6 text-center text-xs text-muted-foreground/60">暂无通知</p>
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
        </div>
      )}
    </div>
  )
}
