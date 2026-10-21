"use client"

import { useEffect, useRef, useState } from "react"
import { usePathname } from "next/navigation"
import { X, Send, Loader2, Gem, RotateCcw, MessageSquarePlus } from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { MimiCat } from "./MimiCat"
import { isImmersivePracticeRoute } from "@/lib/immersive-route"
import { subscribeOpenAiChat } from "@/lib/ai-chat"
import {
  AI_OVERAGE_DIAMOND_COST,
  FREE_AI_CHAT_PER_DAY,
  MEMBER_DAILY_DIAMONDS,
} from "@/lib/membership-benefits"
import { BRAND } from "@/lib/brand"
import { UpgradeCta } from "@/components/home/UpgradeCta"
import { sourceFromPathname } from "@/lib/feedback"

interface Message {
  role: "user" | "assistant"
  content: string
  /** 这条回复是「额度用尽」：气泡里额外渲染领取/开通引导 */
  cta?: boolean
  /** 这条是失败提示：气泡下方给「重试」 */
  retry?: string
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
    return ["月卡和年卡哪个更划算？", "体验会员和正式会员有什么区别？", "怎么领取 3 天体验会员？"]
  }
  if (pathname?.startsWith("/home/courses/")) {
    return ["免费用户能练多少句？", "怎么切换练习模式？", "学到一半换设备会丢进度吗？"]
  }
  return ["怎么领取 3 天体验会员？", "免费用户每节课能练多少句？", "会员有哪些权益？"]
}

export function AiChatWidget() {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const [loggedIn, setLoggedIn] = useState(false)
  const [messages, setMessages] = useState<Message[]>(loadMessages)
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [diamonds, setDiamonds] = useState<number | null>(null)
  const [quota, setQuota] = useState<ChatQuota | null>(null)
  const [showToast, setShowToast] = useState(false)

  // 反馈表单（聊天内闭环）：不跳页面、预填最近一问一答
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [feedbackText, setFeedbackText] = useState("")
  const [feedbackCategory, setFeedbackCategory] = useState("suggestion")
  const [submittingFeedback, setSubmittingFeedback] = useState(false)

  const bottomRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    saveMessages(messages)
  }, [messages])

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

  useEffect(() => subscribeOpenAiChat(() => setOpen(true)), [])

  /**
   * 沉浸式练习页（练习 / 复习作答）不放浮窗按钮：
   * 那是 fixed inset-0 的全屏界面，右下角的按钮正好压在题目区和快捷键提示上。
   * 但仍然允许**通过请求把它打开**（讲解面板 / 看答案浮层的「问小咪」按钮），
   * 因为练习页恰恰是最需要这个老师的地方。
   */
  const immersive = isImmersivePracticeRoute(pathname)
  /** 后台不显示：AI 小咪是学员助手（提问还会消耗钻石） */
  const isAdminRoute = pathname?.startsWith("/admin") ?? false
  /** 登录/绑号页让位，避免盖住认证表单 */
  const isAuthFlowRoute = pathname === "/login" || pathname === "/bind-phone"
  if (pathname === "/" || isAuthFlowRoute || isAdminRoute || !loggedIn || (immersive && !open)) return null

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
    setFeedbackOpen(false)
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
            ? "AI 服务暂时不可用，稍后再试即可；如果一直这样，可以在下方「提交反馈」里告诉我们。"
            : res.status === 429
              ? "提问太频繁了，稍等片刻再试。"
              : (data?.error === "AI 服务未配置"
                  ? "AI 服务暂未配置，请联系管理员。"
                  : "抱歉，这次没有回答成功，可以点「重试」再试一次。")
        setMessages((prev) => [...prev, { role: "assistant", content, retry: userMsg }])
        return
      }

      setMessages((prev) => [...prev, { role: "assistant", content: data.reply }])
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
    setFeedbackOpen(false)
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
    inputRef.current?.focus()
  }

  /** 打开反馈表单：预填最近一问一答（后端限制 500 字，这里先截好）。 */
  function openFeedback() {
    const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content ?? ""
    const lastBot = [...messages].reverse().find((m) => m.role === "assistant")?.content ?? ""
    const draft = [
      lastUser ? `【问题】${lastUser}` : "",
      lastBot ? `【AI 回答】${lastBot}` : "",
      "【补充】",
    ].filter(Boolean).join("\n")
    setFeedbackText(draft.slice(0, 480))
    setFeedbackCategory("suggestion")
    setFeedbackOpen(true)
  }

  async function submitFeedback() {
    if (submittingFeedback) return
    const content = feedbackText.trim()
    if (!content) { toast.error("请填写反馈内容"); return }
    setSubmittingFeedback(true)
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: feedbackCategory,
          content: content.slice(0, 500),
          source: sourceFromPathname(pathname),
        }),
      })
      if (res.ok) {
        toast.success("已提交，感谢反馈！我们会尽快处理 🙏")
        setFeedbackOpen(false)
        setFeedbackText("")
      } else {
        const data = await res.json().catch(() => null)
        toast.error(data?.error ?? "提交失败，请稍后重试")
      }
    } catch {
      toast.error("网络异常，请稍后再试")
    } finally {
      setSubmittingFeedback(false)
    }
  }

  const chips = suggestedQuestions(pathname)

  return (
    <>
      {/* Floating button */}
      {!open && (
        <div
          className={`fixed bottom-8 right-0 z-40 flex flex-col items-end gap-2${
            // 手机端 home 外框有底部 5-tab 栏（≤768px，z-40 同层），
            // 悬浮猫不抬起来会压在 tab 上。非 home 路由（落地页/登录页）
            // 没有 tab 栏，维持贴底。
            pathname.startsWith("/home") ? " max-[768px]:bottom-24" : ""
          }`}
        >
          {showToast && (
            <div
              className="pointer-events-none relative rounded-2xl px-4 py-2.5 shadow-lg"
              style={{
                background: "var(--foreground)",
                color: "var(--background)",
                animation: "toast-float 2.5s ease-in-out infinite",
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
        </div>
      )}

      {/* Chat panel */}
      {open && (
        <div className="fixed bottom-6 right-6 z-50 w-80 sm:w-[360px] h-[520px] bg-card border border-border rounded-2xl shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div
            className="flex items-center justify-between px-4 py-3 shrink-0"
            style={{ background: "linear-gradient(135deg, #7c3aed, #a855f7)" }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <img src="/mimi/mimi-sleep-static.png" alt="" className="h-6 w-auto" />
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
                <img src="/mimi/mimi-sleep-static.png" alt="" className="h-14 w-auto opacity-70" />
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
            {messages.map((msg, i) => (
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
                  style={msg.role === "user" ? { background: "linear-gradient(135deg, #7c3aed, #a855f7)" } : undefined}
                >
                  {msg.content}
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

          {/* 反馈表单（聊天内闭环） */}
          {feedbackOpen ? (
            <div className="shrink-0 border-t border-border p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-foreground/80">提交反馈</span>
                <button
                  type="button"
                  onClick={() => setFeedbackOpen(false)}
                  className="text-[11px] text-muted-foreground hover:text-foreground"
                >
                  取消
                </button>
              </div>
              <select
                value={feedbackCategory}
                onChange={(e) => setFeedbackCategory(e.target.value)}
                className="w-full text-xs rounded-lg border border-border bg-background px-2 py-1.5"
              >
                <option value="bug">🐛 Bug 反馈</option>
                <option value="feature">✨ 功能建议</option>
                <option value="suggestion">💡 使用建议</option>
                <option value="other">📝 其他</option>
              </select>
              <textarea
                value={feedbackText}
                onChange={(e) => setFeedbackText(e.target.value.slice(0, 500))}
                rows={4}
                className="w-full resize-none text-xs rounded-lg border border-border bg-background px-2 py-1.5 focus:outline-none"
                placeholder="补充一下你遇到的问题…"
              />
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-muted-foreground">{feedbackText.length}/500</span>
                <button
                  type="button"
                  disabled={submittingFeedback || !feedbackText.trim()}
                  onClick={() => void submitFeedback()}
                  className="text-xs px-3 py-1.5 rounded-lg text-white disabled:opacity-40"
                  style={{ background: "linear-gradient(135deg, #7c3aed, #a855f7)" }}
                >
                  {submittingFeedback ? "提交中…" : "提交"}
                </button>
              </div>
            </div>
          ) : (
            <div className="shrink-0 px-3 pt-1">
              <button
                type="button"
                onClick={openFeedback}
                className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
              >
                <MessageSquarePlus className="h-3 w-3" />
                没解决？提交反馈（会带上这段对话）
              </button>
            </div>
          )}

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
              style={{ background: "linear-gradient(135deg, #7c3aed, #a855f7)" }}
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  )
}
