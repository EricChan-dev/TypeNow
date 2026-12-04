"use client"

import { useState, useRef, useEffect, useCallback } from "react"
import { memberTierLabel, type MemberTier } from "@/lib/pricing"
import Link from "next/link"
import { useSearchParams, useRouter } from "next/navigation"
import { animate, stagger } from "animejs"
import {
  BookOpen, Camera, Check, Loader2, LogOut, Phone, Crown,
  ChevronRight, Smartphone, MessageCircle,
  ShieldCheck, ReceiptText, Sparkles, X, Plus, Wallet, LockKeyhole,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { signOutAction } from "@/app/actions/auth"
import { hasUnreadRelease, LATEST_RELEASE_DATE, markReleaseRead } from "@/lib/releases"
import { BindWeChatQRCode } from "@/components/auth/BindWeChatQRCode"
import SmsSlider from "@/components/auth/SmsSlider"
import { DELETION_CONFIRM_PHRASE, isConfirmPhraseValid } from "@/lib/account-deletion"
import { DEFAULT_AVATARS } from "@/lib/avatars"
import { CatHeadIcon } from "@/components/common/CatBrandMarks"
import { ReferralBindCard } from "@/components/home/ReferralBindCard"
import { AlipayBindForm } from "@/app/home/partner/alipay/AlipayBindForm"
import { readAiChatVisible, writeAiChatVisible } from "@/lib/ai-chat-preferences"

// ─── Types ────────────────────────────────────────────────────────────────────

interface InitialUser {
  name: string | null
  avatar: string | null
  phone: string | null
  hasWechat: boolean
  isPro: boolean
  isPartner: boolean
  proExpires: string | null
  memberTier: MemberTier
  /** 是否已退订服务通知（见 privacy §2.1 / terms §9 的承诺） */
  notifyOptedOut: boolean
}

interface Sub {
  id: string
  plan: "monthly" | "yearly" | "partner"
  status: "active" | "cancelled" | "expired"
  startsAt: string
  expiresAt: string
}

// ─── Constants ────────────────────────────────────────────────────────────────

const TIER_LABEL: Record<MemberTier, string> = {
  trial:   "试用会员",
  monthly: "月度会员",
  quarterly: "季度会员",
  yearly:  "年度会员",
  partner: "合伙人版",
  free:    "普通用户",
}

const TIER_STYLE: Record<MemberTier, React.CSSProperties> = {
  trial:   { background: "rgba(245,158,11,0.12)", borderColor: "rgba(245,158,11,0.35)", color: "#b45309" },
  monthly: { background: "rgba(37,99,235,0.12)", borderColor: "rgba(37,99,235,0.3)", color: "#2563eb" },
  quarterly: { background: "rgba(8,145,178,0.12)", borderColor: "rgba(8,145,178,0.3)", color: "#0e7490" },
  yearly:  { background: "rgba(124,58,237,0.12)", borderColor: "rgba(124,58,237,0.3)", color: "#7c3aed" },
  partner: { background: "linear-gradient(135deg,rgba(245,158,11,0.18),rgba(234,179,8,0.1))", borderColor: "rgba(217,119,6,0.45)", color: "#b45309" },
  free:    { background: "var(--surface)", borderColor: "var(--border)", color: "var(--muted-foreground)" },
}

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  active:    { label: "生效中",   className: "text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/25" },
  expired:   { label: "已到期",   className: "text-muted-foreground bg-muted/50 border-border" },
  cancelled: { label: "已取消",   className: "text-red-600 dark:text-red-400 bg-red-500/10 border-red-500/25" },
}

// ─── Utility ──────────────────────────────────────────────────────────────────

function maskPhone(phone: string | null): string {
  if (!phone) return "未绑定"
  if (phone.length <= 7) return phone
  return phone.slice(0, 3) + " **** " + phone.slice(-4)
}

function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" })
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionCard({
  title,
  children,
  className,
}: {
  title: string
  children: React.ReactNode
  /**
   * 追加的容器类（2026-11-19）。
   *
   * 个人中心在 PC 上改成了两列栅格，每张卡要自己声明占几列（`lg:col-span-1/2`）。
   * 用 prop 传而不是在外面包一层 div：包一层会让 `.settings-card` 那套入场动画
   * 与 `space-y` 间距都多一层父子关系，容易和卡片自带的 margin 打架。
   */
  className?: string
}) {
  return (
    <div
      className={cn("rounded-2xl border border-border overflow-hidden", className)}
      style={{ background: "var(--surface)" }}
    >
      <div className="px-5 py-3 border-b border-border">
        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-widest">{title}</p>
      </div>
      <div className="px-5 py-4 space-y-3">{children}</div>
    </div>
  )
}

function InfoRow({
  icon,
  label,
  value,
  badge,
  badgeOk,
}: {
  icon: React.ReactNode
  label: string
  value: string
  badge?: string
  badgeOk?: boolean
}) {
  return (
    <div className="flex items-center justify-between py-0.5">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-xl bg-muted flex items-center justify-center shrink-0">
          {icon}
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">{label}</p>
          <p className="text-sm text-foreground/70 font-medium mt-0.5">{value}</p>
        </div>
      </div>
      {badge && (
        <span
          className={cn(
            "text-[10px] font-semibold px-2 py-0.5 rounded-full border",
            badgeOk
              ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-400"
              : "bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-400"
          )}
        >
          {badge}
        </span>
      )}
    </div>
  )
}

function SubRow({ sub }: { sub: Sub }) {
  const cfg = STATUS_CONFIG[sub.status] ?? STATUS_CONFIG.expired
  const isPartner = sub.plan === "partner"
  return (
    <div className="flex items-center justify-between py-3 border-b border-border last:border-0">
      <div>
        <p className="text-sm font-medium text-foreground/70">{memberTierLabel(sub.plan)}</p>
        <p className="text-[11px] text-muted-foreground/60 mt-0.5 font-mono">
          {fmtDate(sub.startsAt)}
          {isPartner ? " · 永久" : ` — ${fmtDate(sub.expiresAt)}`}
        </p>
      </div>
      <span className={cn("text-[10px] font-semibold px-2 py-0.5 rounded-full border", cfg.className)}>
        {cfg.label}
      </span>
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function SettingsClient({ initialUser }: { initialUser: InitialUser }) {
  /**
   * 服务通知开关。
   *
   * 隐私政策 §2.1 与用户协议 §9 都写了「可以随时在设置中关闭服务通知」——
   * 这个开关就是那句话的落点。改动它之前先想清楚：删掉这个开关会让那两句
   * 变成对用户的虚假陈述，而不只是少一个功能。
   */
  const [notifyOptedOut, setNotifyOptedOut] = useState(initialUser.notifyOptedOut)
  const [notifySaving, setNotifySaving] = useState(false)
  const [mimiVisible, setMimiVisible] = useState(true)
  const [unreadRelease, setUnreadRelease] = useState(false)
  useEffect(() => {
    setMimiVisible(readAiChatVisible())
    setUnreadRelease(hasUnreadRelease())
  }, [])
  const router = useRouter()
  const [name, setName] = useState(initialUser.name ?? "")
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [subs, setSubs] = useState<Sub[]>([])
  const [subsLoading, setSubsLoading] = useState(true)
  const [subsError, setSubsError] = useState(false)

  // Bind flow state
  const searchParams = useSearchParams()
  const [showPhoneBind, setShowPhoneBind] = useState(false)
  /**
   * 当前手机号用本地状态渲染，而不是直接读 initialUser.phone：
   * 换绑成功后页面上要立刻显示新号码，而 initialUser 是服务端下发的不可变快照，
   * 只靠 router.refresh() 会有一两秒的旧值窗口（用户会以为没换成）。
   */
  const [boundPhone, setBoundPhone] = useState<string | null>(initialUser.phone ?? null)
  const [showWechatBind, setShowWechatBind] = useState(false)
  const [phoneValue, setPhoneValue] = useState("")
  const [codeValue, setCodeValue] = useState("")
  const [binding, setBinding] = useState(false)
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [passwordSaving, setPasswordSaving] = useState(false)
  const [passwordState, setPasswordState] = useState<"idle" | "success" | "already-set">("idle")
  // 注销账号（自助）
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [deleteConfirmText, setDeleteConfirmText] = useState("")
  const [deleting, setDeleting] = useState(false)

  /**
   * 提交注销。
   *
   * 服务端会做三道拦截（非管理员 / 无未结佣金 / 无在途提现），失败时把原因
   * 如实显示出来 —— 这一处不能像普通表单那样统一报"操作失败"，否则用户
   * 根本不知道要先提现。
   */
  async function handleSetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPasswordState("idle")
    if (password !== confirmPassword) {
      toast.error("两次输入的密码不一致")
      return
    }
    setPasswordSaving(true)
    try {
      const response = await fetch("/api/auth/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, confirmPassword }),
      })
      const payload = (await response.json().catch(() => null)) as { code?: string } | null
      if (!response.ok) {
        if (payload?.code === "password_already_set") {
          setPasswordState("already-set")
          return
        }
        if (payload?.code === "phone_binding_required") {
          toast.error("请先绑定手机号，再设置密码")
          setShowPhoneBind(true)
          return
        }
        toast.error(payload?.code === "invalid_password" ? "密码需为 8-32 位且包含字母和数字" : "设置密码失败，请稍后重试")
        return
      }
      setPassword("")
      setConfirmPassword("")
      setPasswordState("success")
      toast.success("密码已设置")
    } catch {
      toast.error("网络异常，请稍后重试")
    } finally {
      setPasswordSaving(false)
    }
  }

  async function handleDeleteAccount() {
    setDeleting(true)
    try {
      const res = await fetch("/api/user/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: deleteConfirmText }),
      })
      const data = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok) {
        toast.error(data?.error ?? "注销失败，请稍后重试")
        return
      }
      setShowDeleteModal(false)
      toast.success("账号已注销")
      // 会话已在服务端清空，这里把用户送回首页（refresh 让服务端组件重新取用户）
      router.push("/")
      router.refresh()
    } catch {
      toast.error("网络异常，请稍后重试")
    } finally {
      setDeleting(false)
    }
  }
  /**
   * 手机号已被另一个账号占用时的提示。
   * 用常住提示而不是 toast：toast 几秒就没了，而这条信息（"你有两个账号、需要联系客服"）
   * 用户得看懂并照着做，闪一下就消失等于没说。
   */
  const [bindConflict, setBindConflict] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const pageRef = useRef<HTMLDivElement>(null)
  const saveRef = useRef<HTMLButtonElement>(null)

  // Handle bind result query params
  useEffect(() => {
    const bindSuccess = searchParams.get("bind_success")
    const bindError = searchParams.get("bind_error")

    if (bindSuccess === "wechat") {
      toast.success("微信绑定成功")
      // Delay reload so user sees the toast
      setTimeout(() => router.refresh(), 800)
    }
    if (bindError) {
      const messages: Record<string, string> = {
        wechat_already_bound: "该微信已被其他账号绑定",
        already_has_wechat: "当前账号已绑定微信",
        not_logged_in: "绑定超时，请重新登录后再试",
        csrf_mismatch: "绑定验证失败，请重试",
      }
      toast.error(messages[bindError] ?? "绑定失败，请重试")
      // Clean URL param
      const url = new URL(window.location.href)
      url.searchParams.delete("bind_success")
      url.searchParams.delete("bind_error")
      window.history.replaceState({}, "", url.toString())
    }
  }, [searchParams])

  // Code countdown 改由 SmsSlider 内部管理（滑块即发送触发器）

  // Load subscriptions
  useEffect(() => {
    fetch("/api/user/subscriptions")
      .then((r) => r.json())
      .then((d) => setSubs(d.data ?? []))
      .catch(() => setSubsError(true))
      .finally(() => setSubsLoading(false))
  }, [])

  // Entrance animation
  useEffect(() => {
    if (!pageRef.current) return
    const cards = pageRef.current.querySelectorAll(".settings-card")
    animate(cards, {
      translateY: [20, 0],
      opacity: [0, 1],
      duration: 500,
      delay: stagger(70, { start: 60 }),
      ease: "out(3)",
    })
  }, [])

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 1.5 * 1024 * 1024) {
      toast.error("图片不能超过 1.5MB")
      return
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("仅支持 JPG / PNG / WebP")
      return
    }
    const reader = new FileReader()
    reader.onload = (ev) => setAvatarPreview(ev.target?.result as string)
    reader.readAsDataURL(file)
    // reset input so same file can be re-selected
    e.target.value = ""
  }

  const currentAvatar = avatarPreview ?? initialUser.avatar
  const displayName = initialUser.name ?? ""
  const nameChanged = name.trim() !== displayName
  const hasChanges = nameChanged || avatarPreview !== null

  const handleSave = useCallback(async () => {
    if (!hasChanges || saving) return
    setSaving(true)
    try {
      const body: Record<string, string> = {}
      if (nameChanged) body.name = name.trim()
      if (avatarPreview) body.avatar = avatarPreview

      const res = await fetch("/api/user/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? "保存失败")

      // Button success pulse
      if (saveRef.current) {
        animate(saveRef.current, { scale: [1, 1.08, 1], duration: 400, ease: "out(2)" })
      }

      toast.success("保存成功")
      // Soft refresh to sync server state
      setTimeout(() => window.location.reload(), 600)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "保存失败，请重试")
    } finally {
      setSaving(false)
    }
  }, [hasChanges, saving, name, nameChanged, avatarPreview])

  // ─── Bind handlers ──────────────────────────────────────────────────────────

  /**
   * 发短信改由 SmsSlider 触发（滑块对齐拼图 → 服务端判分 → 发短信），
   * 与登录页同口径：原 sendSms / verifyCaptcha / useAliyunCaptcha /
   * handleSendCode 整条阿里云链路已收进 SmsSlider 组件。
   */

  const handleBindPhone = useCallback(async () => {
    if (!/^1[3-9]\d{9}$/.test(phoneValue)) {
      toast.error("请输入有效的手机号")
      return
    }
    if (codeValue.length !== 6) {
      toast.error("请输入6位验证码")
      return
    }
    setBinding(true)
    setBindConflict(null)
    // 已绑定过 → 走换绑接口。**不能**复用 bind/phone：那条路由在撞号时会做
    // 「把微信身份转移到手机号账号、清空当前账号」的账号切换，对已有数据的老
    // 用户是破坏性的。换绑只需要改自己这一行 phone。
    const endpoint = boundPhone ? "/api/auth/change-phone" : "/api/auth/bind/phone"
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phoneValue, code: codeValue }),
      })
      const data = await res.json()
      if (!res.ok) {
        // PHONE_TAKEN：手机号已在另一个账号上（典型的"手机号注册过 + 微信也注册过"）。
        // 这不是输错验证码那种可以重试的错误，所以留在页面上讲清楚，不要用 toast 一闪而过。
        if (data.code === "PHONE_TAKEN") {
          setBindConflict(data.error ?? "该手机号已用于另一个账号")
          return
        }
        throw new Error(data.error ?? "绑定失败")
      }
      // 两种模式都要立刻更新本地号码：boundPhone 是 useState，router.refresh()
      // 只会换掉服务端下发的 props，不会重置已有 state，不手动设就会停在旧值/未绑定。
      toast.success(boundPhone ? "手机号已更换，请用新号码登录" : "手机号绑定成功")
      setBoundPhone(phoneValue)
      setShowPhoneBind(false)
      setPhoneValue("")
      setCodeValue("")
      setTimeout(() => router.refresh(), 800)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "绑定失败，请重试")
    } finally {
      setBinding(false)
    }
  }, [phoneValue, codeValue, boundPhone, router])

  const tier = initialUser.memberTier
  const tierStyle = TIER_STYLE[tier]

  return (
    <div ref={pageRef} className="h-full overflow-y-auto scrollbar-none">
      {/*
        手机 / PC 两套版式（2026-11-19 用户要求「手机版和pc版的分别布局」）：
          · 手机（默认，<1024px）—— 单列，`max-w-lg`，与改版前完全一致，
            一屏一张卡，拇指够得着；
          · PC（≥1024px）—— 放宽到 `max-w-5xl` 并转两列栅格。原来是 512px 的
            一条细长单列钉在宽屏正中，两边的空白比内容还多。

        PC 两列是**两个显式列容器**，不是让卡片靠 grid 自动排位（2026-11-24 修）。
        自动排位有两个坑：
          · `收款支付宝` 只对合伙人生效，它一缺席，后面所有卡整体错一列，
            同一张卡在两类用户下会跑到对面；
          · grid 按行对齐，左列「头像」比右列「账号安全」高一截时，右列中间
            会空出一大块死白。
        改成列内 `flex-col` 后两列各自堆叠，行与行不再相互牵制。
        移动端顺序 = 左列卡片 → 右列卡片，与改动前的单列顺序完全一致。
        `space-y-4` 在栅格模式下关掉（`lg:space-y-0`），列间距交给 `lg:gap-5`。
      */}
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-7 pb-16 space-y-4 lg:max-w-5xl lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-5 lg:items-start">

        {/* Header */}
        <div className="settings-card opacity-0 mb-6 lg:col-span-2 lg:mb-1">
          <h1 className="text-xl font-bold text-foreground">账户设置</h1>
          <p className="text-muted-foreground text-sm mt-1">管理个人信息与订阅</p>
        </div>

        {/* 左列：身份 + 账号安全（手机号 / 手机号密码 / 微信绑定） */}
        <div className="flex flex-col gap-4 lg:col-span-1 lg:gap-5">

          {/* Avatar + Profile */}
          <div
            className="settings-card opacity-0 rounded-2xl border border-border p-4 sm:p-6"
            style={{ background: "var(--surface)" }}
          >
            {/* Avatar upload */}
            <div className="flex flex-col items-center gap-3 mb-6">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="relative group shrink-0"
              >
                <div className="w-20 h-20 rounded-full overflow-hidden border-2 border-border ring-4 ring-brand/15">
                  {currentAvatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={currentAvatar}
                      alt="头像"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full bg-brand/20 flex items-center justify-center text-2xl font-bold text-brand">
                      {(displayName || "U")[0].toUpperCase()}
                    </div>
                  )}
                </div>
                {/* Hover overlay */}
                <div className="absolute inset-0 rounded-full bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <Camera className="h-6 w-6 text-white" />
                </div>
                {/* Preview indicator */}
                {avatarPreview && (
                  <div className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-brand border-2 border-background flex items-center justify-center">
                    <Sparkles className="h-3 w-3 text-white" />
                  </div>
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={handleFileChange}
              />
              <div className="text-center">
                <p className="text-[12px] text-muted-foreground">点击更换头像</p>
                <p className="text-[10px] text-foreground/40 mt-0.5">JPG / PNG / WebP · 最大 1.5MB</p>
              </div>
              {avatarPreview && (
                <button
                  onClick={() => setAvatarPreview(null)}
                  className="text-[11px] text-muted-foreground/60 hover:text-muted-foreground transition-colors"
                >
                  撤销头像更改
                </button>
              )}

              {/* 或选择默认头像：与新用户开箱默认头像同一份清单（lib/avatars.ts）。
                  点选只是写入 avatarPreview（待保存态），仍走下方同一条保存流程；
                  高亮以 currentAvatar 为准 —— 未改动时高亮当前已保存的头像。 */}
              <div className="w-full mt-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1 text-[11px] text-muted-foreground/80">
                    <CatHeadIcon size={13} className="text-brand" />
                    挑选一只喵头像
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const pool = DEFAULT_AVATARS.filter((a) => a.src !== currentAvatar)
                      const pick = pool[Math.floor(Math.random() * pool.length)] ?? DEFAULT_AVATARS[0]
                      if (pick) setAvatarPreview(pick.src)
                    }}
                    className="text-[11px] font-medium text-brand hover:underline"
                  >
                    随机换只喵
                  </button>
                </div>
                <div className="grid grid-cols-5 gap-2 mt-2">
                  {DEFAULT_AVATARS.map((a) => {
                    const active = currentAvatar === a.src
                    return (
                      <button
                        key={a.src}
                        type="button"
                        title={a.label}
                        onClick={() => setAvatarPreview(a.src)}
                        className={cn(
                          "rounded-full overflow-hidden transition-all active:scale-95",
                          active
                            ? "ring-2 ring-brand ring-offset-2 ring-offset-background"
                            : "ring-1 ring-border hover:ring-brand/60"
                        )}
                      >
                        {/* 站内自产 SVG 静态资源，直接 <img> 渲染 */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={a.src}
                          alt={a.label}
                          draggable={false}
                          className="w-full h-full aspect-square"
                        />
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Name input */}
            <div className="space-y-2">
              <label className="text-[11px] text-muted-foreground font-medium uppercase tracking-wider block">
                昵称
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={50}
                placeholder="输入昵称"
                className="w-full bg-muted border border-border rounded-xl px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-brand/50 focus:ring-1 focus:ring-brand/30 transition-all"
              />
            </div>

            {/* Save button */}
            <button
              ref={saveRef}
              onClick={handleSave}
              disabled={!hasChanges || saving}
              className={cn(
                "mt-4 w-full py-3 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-all duration-200",
                hasChanges && !saving
                  ? "text-white active:scale-[0.98]"
                  : "text-foreground/20 cursor-default"
              )}
              style={
                hasChanges
                  ? {
                      background: "linear-gradient(135deg, var(--brand-strong), var(--brand))",
                      boxShadow: "0 0 20px color-mix(in oklab, var(--brand) 30%, transparent)",
                    }
                  : { background: "var(--muted)", border: "1px solid var(--border)" }
              }
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {saving ? "保存中…" : "保存修改"}
            </button>
          </div>

          {/* Account security */}
          <SectionCard title="账号安全">
            {/* Phone row */}
            <div className="flex items-center justify-between py-0.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-muted flex items-center justify-center shrink-0">
                  <Phone className="h-3.5 w-3.5 text-blue-400" />
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">手机号</p>
                  <p className="text-sm text-foreground/70 font-medium mt-0.5">{maskPhone(boundPhone)}</p>
                </div>
              </div>
              {boundPhone ? (
                <div className="flex items-center gap-2">
                  {/* 窄屏只留「更换」：手机号 + 徽标 + 按钮三件套在 358px 里会挤成一坨 */}
                  <span className="hidden sm:inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-emerald-500/10 border-emerald-500/20 text-emerald-400">
                    已绑定
                  </span>
                  <button
                    onClick={() => {
                      setShowPhoneBind(!showPhoneBind)
                      setBindConflict(null)
                    }}
                    className="text-[11px] font-medium text-brand hover:text-brand/80 transition-colors"
                  >
                    {showPhoneBind ? "取消" : "更换"}
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => setShowPhoneBind(!showPhoneBind)}
                  className="flex items-center gap-1 text-[11px] font-medium text-brand hover:text-brand transition-colors"
                >
                  <Plus className="h-3 w-3" />
                  绑定手机号
                </button>
              )}
            </div>

            {/* Phone bind form (expandable) */}
            {showPhoneBind && (
              <div className="space-y-3 pt-1 pb-2">
                {boundPhone && (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    更换后<strong className="text-foreground/80">原手机号立即不能再登录</strong>，
                    请用新号码登录。学习记录、会员权益与分销关系都不受影响。
                  </p>
                )}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground shrink-0">+86</span>
                  <input
                    value={phoneValue}
                    onChange={(e) => setPhoneValue(e.target.value.replace(/\D/g, ""))}
                    maxLength={11}
                    placeholder={boundPhone ? "输入新手机号" : "输入手机号"}
                    className="flex-1 bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-brand/50 transition-all"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    value={codeValue}
                    onChange={(e) => setCodeValue(e.target.value.replace(/\D/g, ""))}
                    maxLength={6}
                    placeholder="验证码"
                    className="flex-1 bg-muted border border-border rounded-lg px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-brand/50 transition-all"
                  />
                  {/* 「获取验证码」就在验证码输入框右侧：点击 → 图形验证码**弹窗** →
                      服务端判分通过才发短信；60s 冷却由组件内部管理。替换原阿里云
                      按钮与挂载点（settings-send-code / settings-captcha-element）。
                      深色面板下按钮自带样式（登录页那个靠 login.css 的既有规则）。 */}
                  <SmsSlider
                    phone={phoneValue}
                    purpose="bind_phone"
                    tone="dark"
                    id="settings-sms-slider"
                    triggerClassName="shrink-0 rounded-lg border border-border bg-muted px-3 py-2 text-sm font-medium text-brand transition-all hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
                <button
                  onClick={handleBindPhone}
                  disabled={binding}
                  className="w-full py-2.5 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 transition-all"
                  style={{
                    background: "linear-gradient(135deg, var(--brand-strong), var(--brand))",
                    boxShadow: "0 0 16px color-mix(in oklab, var(--brand) 25%, transparent)",
                  }}
                >
                  {binding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  {boundPhone ? "确认更换" : "确认绑定"}
                </button>

                {bindConflict && (
                  <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-3">
                    <p className="text-[12px] font-semibold text-amber-400">手机号已被另一个账号使用</p>
                    <p className="text-[11px] leading-relaxed text-muted-foreground mt-1">
                      {bindConflict}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div className="h-px bg-border" />

            {/* Initial password: this is intentionally only offered from the authenticated settings page. */}
            <div className="space-y-3 py-0.5" aria-labelledby="initial-password-title">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-muted flex items-center justify-center shrink-0">
                  <LockKeyhole className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                </div>
                <div>
                  <p id="initial-password-title" className="text-[11px] text-muted-foreground">手机号密码</p>
                  <p className="text-sm text-foreground/70 font-medium mt-0.5">设置初始密码</p>
                </div>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                设置后可使用手机号和密码登录。密码只会以安全哈希保存，不会显示或记录明文。
              </p>
              {passwordState === "success" ? (
                <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.07] px-3.5 py-3 text-[12px] text-emerald-400" role="status">
                  密码已设置，可以使用手机号密码登录。
                </div>
              ) : passwordState === "already-set" ? (
                <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-3 text-[12px] text-amber-700 dark:text-amber-400" role="status">
                  该账号已经设置过密码。如需修改，请先使用忘记密码流程重置。
                </div>
              ) : (
                <form className="space-y-3" onSubmit={handleSetPassword}>
                  <div>
                    <label htmlFor="settings-initial-password" className="sr-only">新密码</label>
                    <input
                      id="settings-initial-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={32}
                      required
                      placeholder="新密码（8-32 位，含字母和数字）"
                      className="w-full bg-muted border border-border rounded-lg px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-brand/50 focus:ring-1 focus:ring-brand/30 transition-all"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-confirm-password" className="sr-only">确认新密码</label>
                    <input
                      id="settings-confirm-password"
                      type="password"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={32}
                      required
                      placeholder="再次输入新密码"
                      className="w-full bg-muted border border-border rounded-lg px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:border-brand/50 focus:ring-1 focus:ring-brand/30 transition-all"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={passwordSaving}
                    className="w-full py-2.5 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 transition-all disabled:cursor-not-allowed disabled:opacity-60"
                    style={{
                      background: "linear-gradient(135deg, var(--brand-strong), var(--brand))",
                      boxShadow: "0 0 16px color-mix(in oklab, var(--brand) 25%, transparent)",
                    }}
                  >
                    {passwordSaving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <LockKeyhole className="h-4 w-4" aria-hidden="true" />}
                    {passwordSaving ? "设置中…" : "设置密码"}
                  </button>
                </form>
              )}
            </div>

            <div className="h-px bg-border" />

            {/* WeChat row */}
            <div className="flex items-center justify-between py-0.5">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-muted flex items-center justify-center shrink-0">
                  <MessageCircle className="h-3.5 w-3.5 text-green-400" />
                </div>
                <div>
                  <p className="text-[11px] text-muted-foreground">微信账号</p>
                  <p className="text-sm text-foreground/70 font-medium mt-0.5">{initialUser.hasWechat ? "已绑定" : "未绑定"}</p>
                </div>
              </div>
              {initialUser.hasWechat ? (
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-400">
                  已绑定
                </span>
              ) : (
                <button
                  onClick={() => setShowWechatBind(true)}
                  className="flex items-center gap-1 text-[11px] font-medium text-emerald-600 hover:text-emerald-500 dark:text-green-400 dark:hover:text-green-300 transition-colors"
                >
                  <Plus className="h-3 w-3" />
                  绑定微信
                </button>
              )}
            </div>
          </SectionCard>
        </div>

        {/* 右列：会员 / 收益 → 通知 / 偏好 → 危险操作。
            列内自己堆叠，所以「收款支付宝」只对合伙人渲染时，后面的卡不会错列。 */}
        <div className="flex flex-col gap-4 lg:col-span-1 lg:gap-5">

          {/* WeChat bind modal */}
          {showWechatBind && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div className="absolute inset-0 bg-black/60" onClick={() => setShowWechatBind(false)} />
              <div
                className="relative rounded-2xl border border-border p-6 w-full max-w-sm bg-card"
              >
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-sm font-semibold text-foreground">绑定微信账号</h3>
                  <button
                    onClick={() => setShowWechatBind(false)}
                    className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center hover:bg-border transition-colors"
                  >
                    <X className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </div>
                <BindWeChatQRCode />
              </div>
            </div>
          )}

          {/* Membership */}
          <SectionCard title="会员信息">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-foreground/70">当前套餐</p>
                {initialUser.proExpires && !initialUser.isPartner && (
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    到期：{fmtDate(initialUser.proExpires)}
                  </p>
                )}
                {initialUser.isPartner && (
                  <p className="text-[11px] text-muted-foreground mt-0.5">永久有效</p>
                )}
              </div>
              <span
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-semibold border"
                style={tierStyle}
              >
                {tier === "partner" && <ShieldCheck className="h-3 w-3" />}
                {tier === "yearly" && <Crown className="h-3 w-3" />}
                {TIER_LABEL[tier]}
              </span>
            </div>

            {!initialUser.isPro && !initialUser.isPartner && (
              <>
                <div className="h-px bg-border" />
                <Link
                  href="/home/membership"
                  className="flex items-center justify-between w-full rounded-xl bg-brand/10 border border-brand/20 px-4 py-3 hover:bg-brand/15 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <Crown className="h-4 w-4 text-brand" />
                    <span className="text-sm font-medium text-brand">升级会员，解锁全部课程</span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-brand/60" />
                </Link>
              </>
            )}
          </SectionCard>

          {/*
            邀请关系（补绑入口，2026-11-02）。
            独立成卡而不是塞进「账号安全」：它不是安全设置，也不会因为泄露造成风险，
            放在会员信息后面符合"我的身份/归属"这一组。已绑定时组件自己渲染成只读。
          */}
          <SectionCard title="邀请关系">
            <ReferralBindCard />
          </SectionCard>

          {/*
            收款支付宝（2026-11-19 用户口径：「收款支付宝要支持个人设置里也可以绑定」）。
            只给合伙人看：/api/partner/alipay 的 POST 本身就要求 isPartner，非合伙人
            放一个点了就报错的入口只会更差。
            表单与独立页 /home/partner/alipay 共用一份实现（embedded），避免涉及钱的
            校验/文案两处漂移。
          */}
          {initialUser.isPartner && (
            <SectionCard title="收款支付宝">
              <p className="text-xs text-muted-foreground">
                支付宝付款的订单，佣金当场打到这个账户，不用再等提现。换号或解绑请联系客服。
              </p>
              <AlipayBindForm embedded />
            </SectionCard>
          )}

          {/* 消息通知退订 —— privacy §2.1 与 terms §9 承诺的开关 */}
          <SectionCard title="消息通知">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">接收服务通知</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  会员到期提醒、学习提醒等。不含促销与营销内容。
                </p>
              </div>
              <button
                role="switch"
                aria-checked={!notifyOptedOut}
                aria-label="接收服务通知"
                disabled={notifySaving}
                onClick={async () => {
                  const next = !notifyOptedOut
                  setNotifySaving(true)
                  // 乐观更新：开关要立刻响应，失败再回滚 —— 否则点了没反应像坏了
                  setNotifyOptedOut(!next)
                  try {
                    const res = await fetch("/api/user/notify-preferences", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ opted_out: !next }),
                    })
                    if (!res.ok) throw new Error(`HTTP ${res.status}`)
                    const json = (await res.json()) as { opted_out: boolean }
                    setNotifyOptedOut(json.opted_out)
                    toast.success(json.opted_out ? "已关闭服务通知" : "已开启服务通知")
                  } catch {
                    setNotifyOptedOut(next)
                    toast.error("设置失败，请稍后重试")
                  } finally {
                    setNotifySaving(false)
                  }
                }}
                className={`relative shrink-0 h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${
                  !notifyOptedOut ? "bg-accent" : "bg-foreground/20"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                    !notifyOptedOut ? "left-[22px]" : "left-0.5"
                  }`}
                />
              </button>
            </div>
            <p className="text-xs text-muted-foreground/60">
              关闭后不会再收到上述通知，不影响账号与已验证的会员权益。
              也可以回复短信中的退订指令，或在公众号内发送「退订」。
            </p>
          </SectionCard>

          <SectionCard title="AI 小咪">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">显示 AI 小咪</p>
                <p className="text-xs text-muted-foreground mt-0.5">关闭后可随时在这里重新开启。</p>
              </div>
              <button
                role="switch"
                aria-checked={mimiVisible}
                aria-label="显示 AI 小咪"
                onClick={() => {
                  const next = !mimiVisible
                  setMimiVisible(next)
                  writeAiChatVisible(next)
                  toast.success(next ? "已开启 AI 小咪" : "已关闭 AI 小咪")
                }}
                className={`relative shrink-0 h-6 w-11 rounded-full transition-colors ${mimiVisible ? "bg-accent" : "bg-foreground/20"}`}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${mimiVisible ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </div>
          </SectionCard>

          {/* Subscription history */}
          <SectionCard title="订阅记录">
            {subsError ? (
              <p className="text-xs text-muted-foreground text-center py-4">加载失败</p>
            ) : subsLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
              </div>
            ) : subs.length === 0 ? (
              <div className="flex flex-col items-center py-8 gap-2">
                <ReceiptText className="h-8 w-8 text-foreground/10" />
                <p className="text-sm text-muted-foreground/60">暂无订阅记录</p>
              </div>
            ) : (
              <div>
                {subs.map((sub) => (
                  <SubRow key={sub.id} sub={sub} />
                ))}
              </div>
            )}
          </SectionCard>

          {/* 帮助与文档：操作手册 + 更新日志（移动端与桌面端统一收纳） */}
          <SectionCard title="帮助与文档">
            <Link
              href="/help"
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/60 px-3.5 py-2.5 transition-colors hover:border-brand/40"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">操作手册</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    选课练习、快捷键、AI 口语与孵化间使用指南
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>

            <Link
              href="/releases"
              onClick={() => {
                markReleaseRead()
                setUnreadRelease(false)
              }}
              className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/60 px-3.5 py-2.5 transition-colors hover:border-brand/40"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-brand/10 text-brand flex items-center justify-center shrink-0">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-foreground">更新日志</p>
                    {unreadRelease && (
                      <span className="inline-flex items-center rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-semibold text-white leading-none">
                        新
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    最近更新：{LATEST_RELEASE_DATE || "查看版本变化"}
                  </p>
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
            </Link>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs text-muted-foreground">
              <Link href="/terms" className="hover:text-foreground transition-colors">
                用户协议
              </Link>
              <Link href="/privacy" className="hover:text-foreground transition-colors">
                隐私政策
              </Link>
              <Link href="/features" className="hover:text-foreground transition-colors">
                功能介绍
              </Link>
            </div>
          </SectionCard>

          {/* 退出与注销（原第二张卡也叫「账号安全」，与上面的卡重名，2026-11-24 改名） */}
          <SectionCard title="退出与注销">
            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <p className="text-sm font-medium text-foreground">退出登录</p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  退出当前设备的登录状态，学习数据与会员权益会安全保留。
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await signOutAction()
                  } catch {
                    /* 忽略：无论成败都跳走 */
                  }
                  window.location.href = "/"
                }}
                className="inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12px] font-medium border border-border text-foreground/80 hover:bg-muted transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                退出
              </button>
            </div>

            <div className="h-px bg-border" />

            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-0.5">
                <p className="text-sm font-medium text-foreground/70">注销账号</p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  清空手机号、微信绑定与个人资料，并退出所有设备。
                  此前练习记录等历史数据会去除身份信息后保留。
                </p>
              </div>
              <button
                onClick={() => {
                  setDeleteConfirmText("")
                  setShowDeleteModal(true)
                }}
                className="shrink-0 px-3 py-1.5 rounded-lg text-[12px] font-medium border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
              >
                注销
              </button>
            </div>
          </SectionCard>

          {/* 注销确认弹窗 */}
          {showDeleteModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
              <div
                className="absolute inset-0 bg-black/60"
                onClick={() => !deleting && setShowDeleteModal(false)}
              />
              <div className="relative rounded-2xl border border-border p-6 w-full max-w-md bg-card flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-foreground">确认注销账号</h3>
                  <button
                    onClick={() => setShowDeleteModal(false)}
                    disabled={deleting}
                    className="w-7 h-7 rounded-lg bg-muted flex items-center justify-center hover:bg-border transition-colors disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </div>

                {/* 把"会失去什么"和"会留下什么"都写清楚：
                    注销是不可逆的，用户有权在点之前知道边界（同一份口径见
                    lib/account-deletion，隐私政策也按它表述） */}
                <div className="rounded-xl bg-muted px-4 py-3 flex flex-col gap-2 text-[12px] leading-relaxed">
                  <p className="font-medium text-foreground">注销后将被清空：</p>
                  <p className="text-muted-foreground">
                    手机号、微信绑定、昵称与头像、邀请码；生词本与句子笔记会被删除；
                    所有设备退出登录。
                  </p>
                  <p className="font-medium text-foreground mt-1">会被保留（去除身份信息）：</p>
                  <p className="text-muted-foreground">
                    练习记录、打卡、钻石、金币与订单流水 —— 用于学习统计与财务凭证，不再关联到你。
                  </p>
                  <p className="font-medium text-foreground mt-1">不可恢复：</p>
                  <p className="text-muted-foreground">
                    {initialUser.isPro && !initialUser.isPartner
                      ? "剩余会员时长、钻石与金币将随账号一并失效，且无法恢复。"
                      : "账号内的钻石与金币将清零，且无法恢复。"}
                  </p>
                </div>

                <div className="flex flex-col gap-1.5">
                  <label className="text-[12px] text-muted-foreground">
                    请输入「{DELETION_CONFIRM_PHRASE}」以确认
                  </label>
                  <input
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder={DELETION_CONFIRM_PHRASE}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-red-500/50"
                  />
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    onClick={() => setShowDeleteModal(false)}
                    disabled={deleting}
                    className="px-4 py-2 rounded-lg text-[13px] font-medium border border-border text-foreground/70 hover:bg-muted transition-colors disabled:opacity-50"
                  >
                    取消
                  </button>
                  <button
                    onClick={handleDeleteAccount}
                    disabled={deleting || !isConfirmPhraseValid(deleteConfirmText)}
                    className="px-4 py-2 rounded-lg text-[13px] font-semibold bg-red-500 text-white hover:bg-red-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {deleting ? "注销中…" : "确认注销"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

      </div>
    </div>
  )
}
