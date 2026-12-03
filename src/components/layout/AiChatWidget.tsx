"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import { X, Send, Loader2, Gem, RotateCcw, ChevronUp } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { MIMI_ASSET_V, MimiCat } from "./MimiCat"
import { isImmersivePracticeRoute } from "@/lib/immersive-route"
import { subscribeOpenAiChat } from "@/lib/ai-chat"
import {
  AI_OVERAGE_DIAMOND_COST,
  FREE_AI_CHAT_PER_DAY,
  MEMBER_DAILY_DIAMONDS,
} from "@/lib/membership-benefits"
import { BRAND } from "@/lib/brand"
import { UpgradeCta } from "@/components/home/UpgradeCta"
import { TRIAL_DAYS } from "@/lib/trial-days"
import { markTrialClaimed } from "@/lib/trial-status-client"
import type { KnowledgeAction } from "@/lib/site-knowledge"
import { AI_CHAT_VISIBILITY_EVENT, readAiChatVisible, writeAiChatVisible } from "@/lib/ai-chat-preferences"

interface Message {
  role: "user" | "assistant"
  content: string
  /** 这条回复是「额度用尽」：气泡里额外渲染领取/开通引导 */
  cta?: boolean
  /** 这条是失败提示：气泡下方给「重试」 */
  retry?: string
  /** 服务端按命中的站内手册下发的可点击操作（链接 / 领取体验等） */
  actions?: KnowledgeAction[]
}

interface ChatQuota {
  limit: number
  remaining: number
}

const STORAGE_KEY = "typenow_ai_chat"
/** localStorage 里最多保留多少条（再长的对话已经超出模型上下文，留着只是占空间） */
const MAX_STORED = 100

function loadMessages(): Message[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return (JSON.parse(raw) as Message[]).slice(-MAX_STORED)
  } catch { /* ignore */ }
  return []
}

function saveMessages(msgs: Message[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(msgs.slice(-MAX_STORED)))
  } catch { /* ignore */ }
}

/**
 * 空状态的建议问题：按页面给，别让用户对着一个空输入框猜「它能问什么」。
 * 站点类问题优先 —— 这正好是它过去最答不上来的一类。
 */
function suggestedQuestions(pathname: string | null): string[] {
  if (pathname?.startsWith("/home/learn/")) {
    return ["这句为什么用这个时态？", "跟读评分怎么用？", "怎么提高打字速度？"]
  }
  if (pathname === "/home/membership") {
    return ["月卡和年卡哪个更划算？", "体验会员和正式会员有什么区别？", `怎么领取 ${TRIAL_DAYS} 天体验会员？`]
  }
  if (pathname?.startsWith("/home/courses/")) {
    return ["免费用户能练多少句？", "怎么切换练习模式？", "学到一半换设备会丢进度吗？"]
  }
  return [`怎么领取 ${TRIAL_DAYS} 天体验会员？`, "免费用户每节课能练多少句？", "会员有哪些权益？"]
}

/**
 * 对话气泡一次最多渲染多少条（从最新往前数）。
 *
 * 小咪的记录是**持久化在 localStorage** 的，聊过几天之后一打开面板就是几十上百条，
 * 滚动条又长又卡，用户还得一路往下翻才能看到最新的回答。所以默认只渲染最近这些，
 * 更早的折叠到顶部「更多」按钮后面，点了才加载（每点一次再多放一屏）。
 */
const CHAT_PAGE = 8

/** 小咪拖动后的固定位置；只存 left/top，尺寸和 viewport 变化时再 clamp。 */
const MIMI_POS_KEY = "typenow_mimi_pos"

interface MimiPos {
  left: number
  top: number
}

interface MimiDrag {
  pointerId: number
  startX: number
  startY: number
  left: number
  top: number
  width: number
  height: number
  moved: boolean
}

function clampMimiPos(left: number, top: number, width: number, height: number): MimiPos {
  const margin = 8
  // 移动端底部有 5-tab 导航栏（≤768px），预留 76px 安全高度避免拖动后压住底栏
  const bottomReserve = window.innerWidth <= 768 ? 76 : 0
  return {
    left: Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - width - margin)),
    top: Math.min(
      Math.max(margin, top),
      Math.max(margin, window.innerHeight - height - margin - bottomReserve),
    ),
  }
}

function readMimiPos(): MimiPos | null {
  try {
    const raw = localStorage.getItem(MIMI_POS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<MimiPos>
    if (typeof parsed.left !== "number" || typeof parsed.top !== "number") return null
    if (!Number.isFinite(parsed.left) || !Number.isFinite(parsed.top)) return null
    return { left: parsed.left, top: parsed.top }
  } catch {
    return null
  }
}

/**
 * 手机端允许出现悬浮小咪的路由（2026-11-19 用户要求）。
 *
 * 原话：「手机端的AI小咪只显示在 home/课程相关的几个页面即可」。
 * 手机上小咪是右下角一只悬浮猫，会压住内容、也容易误触，所以只留在学习动线上：
 *   · `/home` —— 首页（今日任务）
 *   · `/home/courses` —— 我的课程 / 课程广场
 *   · `/home/textbook` —— 教材
 *   · `/home/learn` —— 课程内练习（沉浸页本来就已经整块不渲染，列在这里是为了
 *     让「课程相关」这条口径读起来完整）
 *   · `/home/review` —— 错题复习
 *
 * **桌面端不受影响**：桌面右下角那一小块不压内容，是主动帮助入口，全部页面保留。
 * 判定放在 CSS（`max-[768px]:hidden`）而不是 JS 读 matchMedia —— 后者要处理
 * 水合前后两套结果，很容易让按钮先闪一下再消失。
 */
const MIMI_MOBILE_ROUTE_PREFIXES = [
  "/home/courses",
  "/home/textbook",
  "/home/learn",
  "/home/review",
] as const

function isMimiMobileRoute(pathname: string | null): boolean {
  if (!pathname) return false
  if (pathname === "/home") return true
  return MIMI_MOBILE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}

export function AiChatWidget() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  /** 展开到多少条（从末尾往前数）。超过历史长度时就是「全展开」。 */
  const [visibleCount, setVisibleCount] = useState(CHAT_PAGE)
  const [loggedIn, setLoggedIn] = useState(false)
  const [messages, setMessages] = useState<Message[]>(loadMessages)
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  /** 正在执行「领取体验会员」这类动作，防连点 */
  const [acting, setActing] = useState(false)
  const [diamonds, setDiamonds] = useState<number | null>(null)
  const [quota, setQuota] = useState<ChatQuota | null>(null)
  const [showToast, setShowToast] = useState(false)
  /** null 表示还没拖过，继续用原来的 bottom/right 布局（含手机端避让 tab）。 */
  const [mimiPos, setMimiPos] = useState<MimiPos | null>(null)
  const [mimiVisible, setMimiVisible] = useState(true)
  /** 移动端打开面板时随 visualViewport 动态适配高度与底边距，防止软键盘或横屏裁切 */
  const [panelViewportStyle, setPanelViewportStyle] = useState<React.CSSProperties | undefined>(undefined)
  const router = useRouter()

  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const mimiRef = useRef<HTMLDivElement>(null)
  const mimiDragRef = useRef<MimiDrag | null>(null)
  const mimiLatestRef = useRef<MimiPos | null>(null)
  const suppressMimiClickRef = useRef(false)

  useEffect(() => {
    setMimiVisible(readAiChatVisible())
    const onVisibilityChange = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail
      setMimiVisible(typeof detail === "boolean" ? detail : readAiChatVisible())
      if (detail === false) setOpen(false)
    }
    window.addEventListener(AI_CHAT_VISIBILITY_EVENT, onVisibilityChange)
    return () => window.removeEventListener(AI_CHAT_VISIBILITY_EVENT, onVisibilityChange)
  }, [])

  useEffect(() => {
    saveMessages(messages)
  }, [messages])

  // 恢复上次拖到的位置。等首帧渲染完再 setState，顺便按当前屏幕把坐标夹回可见区，
  // 避免换设备/转屏后小咪停在屏幕外。
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      const saved = readMimiPos()
      if (!saved) return
      const el = mimiRef.current
      if (!el) {
        setMimiPos(saved)
        return
      }
      const rect = el.getBoundingClientRect()
      setMimiPos(clampMimiPos(saved.left, saved.top, rect.width, rect.height))
    })
    return () => window.cancelAnimationFrame(id)
  }, [])

  // 视口变窄/转屏后，把位置拉回可见区域，避免小咪被甩到屏幕外。
  useEffect(() => {
    const onResize = () => {
      const el = mimiRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      setMimiPos((prev) => {
        if (!prev) return prev
        const next = clampMimiPos(prev.left, prev.top, rect.width, rect.height)
        return next.left === prev.left && next.top === prev.top ? prev : next
      })
    }
    window.addEventListener("resize", onResize)
    window.addEventListener("orientationchange", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      window.removeEventListener("orientationchange", onResize)
    }
  }, [])

  function onMimiPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    const el = mimiRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    mimiDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    }
    mimiLatestRef.current = mimiPos
    // 捕获后，手指移出按钮甚至移出视口也能继续收到 move/up
    el.setPointerCapture(e.pointerId)
  }

  function onMimiPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const drag = mimiDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    // 6px 以内当点击，避免手指轻微抖动被误判成拖动
    if (!drag.moved && Math.hypot(dx, dy) < 6) return
    drag.moved = true
    e.preventDefault()
    const next = clampMimiPos(drag.left + dx, drag.top + dy, drag.width, drag.height)
    mimiLatestRef.current = next
    setMimiPos(next)
  }

  function onMimiPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const drag = mimiDragRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    mimiDragRef.current = null
    if (drag.moved) {
      const next = mimiLatestRef.current
      if (next) {
        try { localStorage.setItem(MIMI_POS_KEY, JSON.stringify(next)) } catch { /* ignore */ }
      }
    } else {
      setOpen(true)
    }
    // 拖动结束浏览器仍会补一个 click；这里 suppresses 掉，避免误开面板。
    suppressMimiClickRef.current = true
    window.setTimeout(() => { suppressMimiClickRef.current = false }, 0)
  }

  function onMimiPointerCancel() {
    mimiDragRef.current = null
  }

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then(({ user }) => {
        if (user) {
          setLoggedIn(true)
          setDiamonds(user.diamonds ?? null)
          if (user.chat_quota) setQuota(user.chat_quota as ChatQuota)
        }
      })
      .catch(() => null)
  }, [])

  useEffect(() => {
    if (open) bottomRef.current?.scrollIntoView({ behavior: "smooth" })
  }, [messages, open])

  useEffect(() => {
    setShowToast(!open)
  }, [open])

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  // 移动端打开面板时监听 visualViewport：软键盘弹起或横屏时缩小面板并上移，
  // 保证顶部关闭按钮 X 与底部输入框/发送按钮始终在可视区内。
  useEffect(() => {
    if (!open || typeof window === "undefined") {
      setPanelViewportStyle(undefined)
      return
    }
    const update = () => {
      const vv = window.visualViewport
      if (!vv || window.innerWidth > 768) {
        setPanelViewportStyle(undefined)
        return
      }
      const pad = 12
      const keyboardOffset = Math.max(0, window.innerHeight - (vv.offsetTop + vv.height))
      const availableHeight = Math.max(220, Math.floor(vv.height - pad * 2))
      setPanelViewportStyle({
        maxHeight: `${availableHeight}px`,
        bottom: `${Math.round(pad + keyboardOffset)}px`,
      })
    }
    update()
    const vv = window.visualViewport
    vv?.addEventListener("resize", update)
    vv?.addEventListener("scroll", update)
    window.addEventListener("resize", update)
    window.addEventListener("orientationchange", update)
    return () => {
      vv?.removeEventListener("resize", update)
      vv?.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
      window.removeEventListener("orientationchange", update)
    }
  }, [open])

  useEffect(() => subscribeOpenAiChat(() => {
    if (mimiVisible) setOpen(true)
  }), [mimiVisible])

  /**
   * 沉浸式练习页（练习 / 复习作答）不放浮窗按钮：
   * 那是 fixed inset-0 的全屏界面，右下角的按钮正好压在题目区和快捷键提示上。
   *
   * 这里还留着一条「被请求时仍可打开」的逃生门（`immersive && !open` 时整体不渲染）。
   * 2026-11 用户要求去掉练习页的「问小咪」按钮后，这条路径**当前没有调用方** ——
   * 但 subscribeOpenAiChat 的订阅与这条判定保留，将来任何页面内组件只要调
   * `requestOpenAiChat()`，沉浸页里同样能把面板打开。
   */
  const immersive = isImmersivePracticeRoute(pathname)
  /** 后台不显示：AI 小咪是学员助手（提问还会消耗钻石） */
  const isAdminRoute = pathname?.startsWith("/admin") ?? false
  /** 登录/绑号页让位，避免盖住认证表单 */
  const isAuthFlowRoute = pathname === "/login" || pathname === "/bind-phone"
  /**
   * 手机端是否收起小咪：只留「首页 + 课程相关」几个页面。
   *
   * 这里只算「该不该在手机上藏」，真正的隐藏交给 className 里的
   * `max-[768px]:hidden` —— 桌面端同一个组件照样渲染。见 isMimiMobileRoute。
   */
  const mobileHidesMimi = !isMimiMobileRoute(pathname)
  /**
   * 点小咪回复下方的操作。
   *
   * 两种：普通站内链接直接 router.push；claim-trial 是「就地完成」的动作 ——
   * 弹一次确认框，确认后调领取接口，不用用户再自己找会员中心。
   */
  async function runAction(action: KnowledgeAction) {
    if (action.id === "claim-trial") {
      if (action.confirm && !window.confirm(action.confirm)) return
      setActing(true)
      try {
        const res = await fetch("/api/trial/claim", { method: "POST" })
        const d = (await res.json().catch(() => ({}))) as { error?: string }
        if (!res.ok) throw new Error(d.error || "领取失败，请稍后重试")
        markTrialClaimed()
        toast.success(`已领取 ${TRIAL_DAYS} 天体验会员`)
        router.refresh()
        setOpen(false)
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "领取失败，请稍后重试")
      } finally {
        setActing(false)
      }
      return
    }
    if (action.href) {
      router.push(action.href)
      setOpen(false)
    }
  }

  if (pathname === "/" || isAuthFlowRoute || isAdminRoute || !loggedIn || !mimiVisible || (immersive && !open)) return null

  /** 今日免费次数用完、且钻石不够一次时，本地直接给付费墙，不再打一次必然失败的请求 */
  const quotaExhausted =
    quota !== null && quota.remaining <= 0 && (diamonds ?? 0) < AI_OVERAGE_DIAMOND_COST

  async function send(text: string) {
    const userMsg = text.trim()
    if (!userMsg || sending) return
    if (quotaExhausted) {
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: `💎 今天的免费问答次数已用完（每天 ${quota?.limit ?? FREE_AI_CHAT_PER_DAY} 次）。钻石由会员每天赠送（${MEMBER_DAILY_DIAMONDS} 颗/天），开通会员后可以继续提问；超额每次 ${AI_OVERAGE_DIAMOND_COST} 颗钻石。`,
          cta: true,
        },
      ])
      return
    }

    setInput("")
    const newMessages: Message[] = [...messages, { role: "user", content: userMsg }]
    setMessages(newMessages)
    setSending(true)

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userMsg,
          history: newMessages.slice(-10, -1),
          // 让模型知道用户在哪一页（只传路径，不带参数），才能答「这一页是干嘛的」
          page: pathname ?? "",
        }),
      })
      const data = await res.json().catch(() => null)

      if (res.status === 402 || data?.error === "diamond_insufficient") {
        const d = typeof data?.diamonds === "number" ? data.diamonds : diamonds ?? 0
        setDiamonds(d)
        if (data?.quota) setQuota(data.quota as ChatQuota)
        setMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content:
              `💎 免费提问次数已用完（每天 ${quota?.limit ?? FREE_AI_CHAT_PER_DAY} 次），当前钻石 ${d} 颗、` +
              `每次需 ${AI_OVERAGE_DIAMOND_COST} 颗。钻石由会员每天赠送 ${MEMBER_DAILY_DIAMONDS} 颗，` +
              "开通会员后可以继续提问。",
            cta: true,
          },
        ])
        return
      }

      if (res.status === 401) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: "登录状态已失效，请刷新页面重新登录后再问。" },
        ])
        return
      }

      if (!res.ok || data?.error) {
        // 区分「服务端没配 key / 上游挂了」与「网络问题」：两者用户能做的事不同
        const content =
          res.status === 503
            ? "AI 服务暂时不可用，稍后再试即可。"
            : res.status === 429
              ? "提问太频繁了，稍等片刻再试。"
              : (data?.error === "AI 服务未配置"
                  ? "AI 服务暂未配置，请联系管理员。"
                  : "抱歉，这次没有回答成功，可以点「重试」再试一次。")
        setMessages((prev) => [...prev, { role: "assistant", content, retry: userMsg }])
        return
      }

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: data.reply,
          // 服务端确定性下发；老响应没有这个字段时保持 undefined
          actions: Array.isArray(data.actions) ? (data.actions as KnowledgeAction[]) : undefined,
        },
      ])
      if (typeof data.diamondsLeft === "number") setDiamonds(data.diamondsLeft)
      if (data.quota) setQuota(data.quota as ChatQuota)
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "网络异常，没收到回答。可以点「重试」再试一次。", retry: userMsg },
      ])
    } finally {
      setSending(false)
    }
  }

  function handleKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      void send(input)
    }
  }

  function startNewChat() {
    setMessages([])
    setVisibleCount(CHAT_PAGE)
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
    inputRef.current?.focus()
  }

  const chips = suggestedQuestions(pathname)

  /**
   * 折叠窗口：从**最新往前**数 `visibleCount` 条。
   *
   * 用「从末尾切片」而不是「记住第一条下标」，这样新消息进来时窗口自动跟着走，
   * 不需要在发消息/收回复的每条路径上手工调整（那正是容易漏的地方）。
   */
  const hiddenCount = Math.max(0, messages.length - visibleCount)
  const visibleMessages = hiddenCount > 0 ? messages.slice(hiddenCount) : messages

  return (
    <>
      {/* Floating button */}
      {!open && (
        <div
          ref={mimiRef}
          onPointerDown={onMimiPointerDown}
          onPointerMove={onMimiPointerMove}
          onPointerUp={onMimiPointerUp}
          onPointerCancel={onMimiPointerCancel}
          onClickCapture={(e) => {
            if (suppressMimiClickRef.current) {
              e.preventDefault()
              e.stopPropagation()
              suppressMimiClickRef.current = false
            }
          }}
          style={mimiPos ? { left: mimiPos.left, top: mimiPos.top, right: "auto", bottom: "auto", touchAction: "none" } : { touchAction: "none" }}
          className={`mimi-launcher group fixed bottom-8 right-0 z-40 flex flex-col items-end gap-2${
            // 手机端 home 外框有底部 5-tab 栏（≤768px，z-40 同层），
            // 悬浮猫不抬起来会压在 tab 上。非 home 路由（落地页/登录页）
            // 没有 tab 栏，维持贴底。
            pathname.startsWith("/home") ? " max-[768px]:bottom-20 max-[768px]:right-2.5 max-[768px]:scale-75 max-[768px]:origin-bottom-right" : ""
          }${
            // 非「首页 / 课程相关」页：手机上整块收起，桌面端不动（见 isMimiMobileRoute）
            mobileHidesMimi ? " max-[768px]:hidden" : ""
          }`}
        >
          {showToast && (
            <div
              className="pointer-events-none absolute bottom-full right-0 mb-2 rounded-2xl px-4 py-2.5 shadow-lg opacity-0 transition-opacity duration-200 group-hover:opacity-100 max-[768px]:hidden"
              style={{
                background: "var(--foreground)",
                color: "var(--background)",
              }}
            >
              <p className="text-sm whitespace-nowrap">有问题就找AI小咪吧</p>
              <div
                className="absolute -bottom-1.5 right-6 w-3 h-3 rotate-45"
                style={{ background: "var(--foreground)" }}
              />
            </div>
          )}
          <MimiCat onActivate={() => setOpen(true)} />
           {/* 关闭叉号：默认隐身，鼠标移入悬浮猫（或键盘 Tab 到它）才浮出；
               触屏端没有 hover，常显 —— 规则见 globals.css 的 .mimi-close。 */}
           <button
             type="button"
             aria-label="关闭 AI 小咪"
             title="关闭 AI 小咪"
             onPointerDown={(event) => event.stopPropagation()}
             onClick={(event) => {
               event.stopPropagation()
               setOpen(false)
               writeAiChatVisible(false)
             }}
              className="mimi-close absolute -top-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card/95 text-muted-foreground shadow-sm hover:bg-card hover:text-foreground"
           >
             <X className="h-3 w-3" aria-hidden="true" />
           </button>
        </div>
      )}

      {/* Chat panel */}
      {open && (
        <div
          style={panelViewportStyle}
          className={`fixed bottom-3 right-3 sm:bottom-6 sm:right-6 z-[60] w-[calc(100vw-24px)] max-w-[calc(100vw-24px)] sm:w-[360px] h-[min(520px,calc(100dvh-24px))] max-h-[calc(100dvh-24px)] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden${
          // 与悬浮按钮同一口径：手机端只在「首页 / 课程相关」页出现。
          // 面板单独也要挂一遍 —— 它是独立 fixed 根节点，不继承按钮那层的隐藏。
          mobileHidesMimi ? " max-[768px]:hidden" : ""
        }`}>
          {/* Header */}
          <div
            className="flex items-center justify-between px-4 py-3 shrink-0"
            style={{ background: "linear-gradient(135deg, var(--brand-strong), var(--brand))" }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <img src={`/mimi/mimi-sleep-static.png${MIMI_ASSET_V}`} alt="" className="h-6 w-auto" />
              <span className="text-sm font-semibold text-white">AI小咪</span>
              {quota ? (
                <span
                  className="text-[11px] text-white/70 ml-1 truncate"
                  title={`每天 ${quota.limit} 次免费提问，超出后 ${AI_OVERAGE_DIAMOND_COST} 钻/条`}
                >
                  剩余 {quota.remaining}/{quota.limit} 次
                </span>
              ) : (
                <span className="text-[11px] text-white/70 ml-1">· {AI_OVERAGE_DIAMOND_COST}💎/条</span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {diamonds !== null && (
                <span className="flex items-center gap-1 text-[12px] text-white/80 font-medium" title="钻石余额">
                  <Gem className="h-3.5 w-3.5" />
                  {diamonds}
                </span>
              )}
              <button
                onClick={startNewChat}
                className="text-white/70 hover:text-white transition-colors"
                title="开始新对话（清空当前记录）"
                aria-label="开始新对话"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                onClick={() => setOpen(false)}
                className="text-white/70 hover:text-white transition-colors"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.length === 0 && (
              <div className="flex flex-col items-center text-center text-muted-foreground/60 text-sm gap-3 pt-4">
                <img src={`/mimi/mimi-sleep-static.png${MIMI_ASSET_V}`} alt="" className="h-14 w-auto opacity-70" />
                <div>
                  <p>你好！我是AI小咪，{BRAND.nameZh}的学习助手</p>
                  <p className="text-xs mt-1">英语问题、网站用法、会员与额度，都可以问我</p>
                </div>
                <div className="flex flex-col gap-2 w-full">
                  {chips.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void send(q)}
                      className="text-left text-[13px] px-3 py-2 rounded-xl bg-muted hover:bg-muted/70 text-foreground/80 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + CHAT_PAGE)}
                className="w-full flex items-center justify-center gap-1 text-xs text-muted-foreground/80 hover:text-foreground py-1.5 rounded-lg hover:bg-muted/60 transition-colors"
                title="展开更早的对话"
              >
                <ChevronUp className="h-3.5 w-3.5" />
                更多（还有 {hiddenCount} 条）
              </button>
            )}
            {visibleMessages.map((msg, i) => (
              <div
                key={i}
                className={cn("flex", msg.role === "user" ? "justify-end" : "justify-start")}
              >
                <div
                  className={cn(
                    "max-w-[85%] rounded-xl px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap",
                    msg.role === "user"
                      ? "text-white rounded-br-sm"
                      : "bg-muted text-foreground rounded-bl-sm"
                  )}
                  style={msg.role === "user" ? { background: "linear-gradient(135deg, var(--brand-strong), var(--brand))" } : undefined}
                >
                  {msg.content}
                  {msg.role === "assistant" && msg.actions?.length ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {msg.actions.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          disabled={acting}
                          onClick={() => void runAction(a)}
                          className="text-xs px-2.5 py-1 rounded-full border border-primary/40 text-primary bg-primary/5 hover:bg-primary/10 disabled:opacity-50 transition-colors"
                        >
                          {a.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {msg.role === "assistant" && msg.cta ? (
                    <UpgradeCta className="mt-2" upgradeLabel="开通会员继续提问" />
                  ) : null}
                  {msg.retry ? (
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={() => void send(msg.retry!)}
                        className="text-xs px-2 py-1 rounded-md border border-border hover:bg-background/60 transition-colors"
                      >
                        重试
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {sending && (
              <div className="flex justify-start">
                <div className="bg-muted rounded-xl rounded-bl-sm px-3 py-2">
                  <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* 反馈不再放表单：小咪识别到反馈/建议时在服务端自动整理落库（via='ai'） */}

          {/* Input */}
          <div className="shrink-0 border-t border-border px-3 py-2 flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value.slice(0, 300))}
              onKeyDown={handleKey}
              placeholder={quotaExhausted ? "今日免费次数已用完，开通会员可继续" : "输入问题… (Enter 发送)"}
              rows={1}
              className="flex-1 resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none py-1.5 max-h-24 overflow-y-auto"
              style={{ lineHeight: "1.5" }}
            />
            <button
              onClick={() => void send(input)}
              disabled={sending || !input.trim()}
              aria-label="发送"
              className="shrink-0 flex items-center justify-center w-8 h-8 rounded-lg text-white transition-opacity hover:opacity-90 disabled:opacity-40"
              style={{ background: "linear-gradient(135deg, var(--brand-strong), var(--brand))" }}
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  )
}
