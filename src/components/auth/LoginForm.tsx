"use client"

import { useState, useCallback, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { Check, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { trackLoginSuccess, trackLoginView } from "@/lib/analytics"
import QRCode from "qrcode"
import { WeChatQRCode } from "@/components/auth/WeChatQRCode"
import { ContactModal } from "@/components/auth/ContactModal"
import SmsSlider from "@/components/auth/SmsSlider"

type LoginTab = "wechat" | "phone"
type PhoneMode = "password" | "sms" | "reset"

function safeLoginPath(value: unknown, fallback = "/home"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\x00-\x1f\x7f]/.test(value)) return fallback
  return value
}

function ConsentControl({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <div className={checked ? "form-control on" : "form-control"}>
      <button type="button" role="checkbox" aria-checked={checked} aria-label="我已阅读并同意用户协议、隐私政策和儿童隐私保护政策" onClick={onToggle}>
        <Check aria-hidden />
      </button>
      <span>
        我已阅读并同意 <Link href="/terms">《用户协议》</Link>、<Link href="/privacy">《隐私政策》</Link>和<Link href="/children-privacy">《儿童隐私保护政策》</Link>
        <small>未成年人须由监护人代为注册并同意本政策；账号由监护人注册与管理。</small>
      </span>
    </div>
  )
}

const ERROR_MESSAGES: Record<string, string> = {
  invalid_callback: "微信回调参数错误，请重试", csrf_mismatch: "安全验证失败，请刷新页面重试", code_expired: "微信授权码已过期，请重新扫码", code_used: "微信授权码已被使用，请重新扫码", wechat_invalid_code: "微信授权码无效，请重新扫码", network_error: "微信服务连接失败，请稍后重试", server_error: "服务异常，请稍后重试", signin_failed: "登录失败，请重试",
  phone_binding_required: "请先绑定手机号，再设置密码",
  password_not_set: "该账号尚未设置密码，请使用短信登录", invalid_credentials: "手机号或密码错误", password_already_set: "该账号已设置密码", invalid_password: "密码需为 8-32 位且包含字母和数字", code_invalid: "验证码错误或已过期", invalid_code: "验证码错误或已过期", rate_limited: "操作过于频繁，请稍后再试",
}

export function LoginForm({ initialTab = "wechat", touchOnly = false, autoWechatOAuth = false }: { initialTab?: LoginTab; touchOnly?: boolean; autoWechatOAuth?: boolean }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const [activeTab, setActiveTab] = useState<LoginTab>(initialTab)
  const [phoneMode, setPhoneMode] = useState<PhoneMode>(touchOnly || autoWechatOAuth || initialTab === "phone" ? "sms" : "password")
  const [phone, setPhone] = useState("")
  const [code, setCode] = useState("")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [consentOk, setConsentOk] = useState(true)
  const [consentPrompt, setConsentPrompt] = useState<"phone" | "wechat" | null>(null)
  const [pendingWechatNext, setPendingWechatNext] = useState<string | null>(null)
  const [contactOpen, setContactOpen] = useState(false)
  const [devQrDataUrl, setDevQrDataUrl] = useState<string | null>(null)
  const isDevEnv = process.env.NODE_ENV === "development"
  const rawRedirect = searchParams.get("redirect")
  const redirectTo = safeLoginPath(rawRedirect)
  const rawNext = searchParams.get("next")
  const afterLogin = safeLoginPath(rawNext, redirectTo)

  const handleWechatSuccess = useCallback(async (nextPath: string) => {
    if (consentOk) return true
    setPendingWechatNext(nextPath); setConsentPrompt("wechat"); return false
  }, [consentOk])

  useEffect(() => { trackLoginView(searchParams.get("from") ?? undefined) }, [])
  useEffect(() => {
    if (!isDevEnv) return
    QRCode.toDataURL(`${window.location.origin}/api/auth/dev-login`, { width: 160, margin: 1 }).then(setDevQrDataUrl)
  }, [isDevEnv])
  useEffect(() => {
    const errorParam = searchParams.get("error")
    if (errorParam) { if (!touchOnly && !autoWechatOAuth && initialTab === "wechat" && ["code_expired", "code_used", "wechat_invalid_code", "csrf_mismatch"].includes(errorParam)) setActiveTab("wechat"); toast.error(ERROR_MESSAGES[errorParam] || "登录失败，请重试") }
  }, [searchParams, touchOnly, autoWechatOAuth])

  const handlePasswordLogin = useCallback(async (explicitConsent = false) => {
    if (!phone.trim() || !password) { toast.error("请输入手机号和密码"); return }
    if (!consentOk && !explicitConsent) { setConsentPrompt("phone"); return }
    setLoading(true)
    try {
      const res = await fetch("/api/auth/login-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: phone.trim(), password, nextPath: afterLogin }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(ERROR_MESSAGES[data.code] || data.error || "登录失败，请重试"); if (data.code === "password_not_set") setPhoneMode("sms"); return }
      trackLoginSuccess("phone"); toast.success("登录成功"); router.push(data.nextPath || afterLogin); router.refresh()
    } catch { toast.error("登录失败，请重试") } finally { setLoading(false) }
  }, [phone, password, consentOk, afterLogin, router])

  const handleSmsLogin = useCallback(async (explicitConsent = false) => {
    if (!phone.trim() || !code.trim()) { toast.error("请输入手机号和验证码"); return }
    if (!consentOk && !explicitConsent) { setConsentPrompt("phone"); return }
    setLoading(true)
    try {
      const res = await fetch("/api/auth/verify-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: phone.trim(), code: code.trim(), policyAgreed: consentOk || explicitConsent }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(ERROR_MESSAGES[data.code] || data.error || "验证码错误"); return }
      trackLoginSuccess("phone"); toast.success("登录成功"); router.push(afterLogin); router.refresh()
    } catch { toast.error("登录失败，请重试") } finally { setLoading(false) }
  }, [phone, code, consentOk, afterLogin, router])

  const handleReset = useCallback(async (explicitConsent = false) => {
    if (!phone.trim() || !code.trim() || !password || password !== confirmPassword) { toast.error("请完整填写手机号、验证码和两次密码"); return }
    if (!consentOk && !explicitConsent) { setConsentPrompt("phone"); return }
    setLoading(true)
    try {
      const res = await fetch("/api/auth/reset-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: phone.trim(), code: code.trim(), password, confirmPassword, nextPath: afterLogin }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { toast.error(ERROR_MESSAGES[data.code] || data.error || "重置密码失败"); return }
      trackLoginSuccess("phone"); toast.success("密码重置成功"); router.push(safeLoginPath(data.nextPath, afterLogin)); router.refresh()
    } catch { toast.error("重置密码失败，请重试") } finally { setLoading(false) }
  }, [phone, code, password, confirmPassword, consentOk, afterLogin, router])

  const pickTab = (tab: LoginTab) => setActiveTab(tab)
  const phoneSubmit = phoneMode === "password" ? handlePasswordLogin : phoneMode === "sms" ? handleSmsLogin : handleReset
  const isPasswordEntry = phoneMode === "password" || phoneMode === "reset"

  return <>
    {!touchOnly && !autoWechatOAuth && <div className="login-ref__tabs logintab" role="tablist" aria-label="登录方式">
      <button type="button" role="tab" id="login-tab-wechat" aria-controls="login-panel-wechat" className={activeTab === "wechat" ? "on" : undefined} aria-selected={activeTab === "wechat"} onClick={() => pickTab("wechat")}>微信扫码登录</button>
      <button type="button" role="tab" id="login-tab-phone" aria-controls="login-panel-phone" className={activeTab === "phone" ? "on" : undefined} aria-selected={activeTab === "phone"} onClick={() => pickTab("phone")}>手机号登录</button>
    </div>}
    <div className="login-ref__content loginContent">
      <div role="tabpanel" id="login-panel-phone" aria-labelledby="login-tab-phone" hidden={activeTab !== "phone"} className={activeTab === "phone" ? "content on" : "content"}>
        <div className="form">
          <div className="login-panel-heading"><button type="button" className="login-back-wechat" onClick={() => pickTab("wechat")} hidden={touchOnly || autoWechatOAuth}>返回微信扫码登录</button><strong>{phoneMode === "reset" ? "重置密码" : phoneMode === "sms" ? "短信登录" : "手机号密码登录"}</strong></div>
          <p><label>手机号码</label><span>+86</span><input type="tel" value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, "").slice(0, 11))} placeholder="请输入手机号" maxLength={11} autoComplete="username" style={{ paddingLeft: 75 }} /></p>
          {(phoneMode === "sms" || phoneMode === "reset") && <p><label>验证码</label><input type="text" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="请输入验证码" maxLength={6} style={{ paddingRight: 118 }} /><SmsSlider phone={phone} id="login-sms-slider" purpose={phoneMode === "reset" ? "reset_password" : "login"} /></p>}
          {isPasswordEntry && <><p><label>{phoneMode === "reset" ? "新密码" : "密码"}</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="8-32 位，包含字母和数字" autoComplete={phoneMode === "password" ? "current-password" : "new-password"} /></p>{phoneMode !== "password" && <p><label>确认密码</label><input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="请再次输入密码" autoComplete="new-password" /></p>}</>}
          <button type="button" className="login" onClick={() => void phoneSubmit()} disabled={loading}>{loading && <Loader2 aria-hidden className="mr-2 inline-block h-4 w-4 animate-spin" />}{phoneMode === "password" ? "立即登录" : phoneMode === "sms" ? "短信登录" : "确认重置密码"}</button>
          <div className="login-mode-links">{phoneMode === "password" ? <><button type="button" onClick={() => setPhoneMode("sms")}>短信登录</button><button type="button" onClick={() => setPhoneMode("reset")}>忘记密码</button></> : <button type="button" onClick={() => setPhoneMode("password")}>密码登录</button>}</div>
          <div className="support-tip">如果登录遇到问题 <button type="button" onClick={() => setContactOpen(true)}>请联系客服</button>{autoWechatOAuth && <button type="button" onClick={() => pickTab("wechat")}>用微信登录</button>}</div>
        </div><ConsentControl checked={consentOk} onToggle={() => setConsentOk(v => !v)} />
      </div>
      {!touchOnly && <div role="tabpanel" id="login-panel-wechat" aria-labelledby="login-tab-wechat" hidden={activeTab !== "wechat"} className={activeTab === "wechat" ? "content code on" : "content code"}><p className="wechat-primary-label">使用微信扫码登录</p><WeChatQRCode active={activeTab === "wechat"} onLoginSuccess={handleWechatSuccess} />{autoWechatOAuth && <p className="support-tip" style={{ textAlign: "center", marginTop: 12 }}>授权遇到问题？<button type="button" onClick={() => pickTab("phone")}>用手机号登录</button></p>}<ConsentControl checked={consentOk} onToggle={() => setConsentOk(v => !v)} /></div>}
    </div>
    {consentPrompt && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-labelledby="login-consent-title" className="w-full max-w-sm rounded-xl bg-white p-6 text-gray-900 shadow-xl"><h2 id="login-consent-title">请阅读并确认协议</h2><p>继续前请阅读<Link href="/terms" target="_blank">《用户协议》</Link>、<Link href="/privacy" target="_blank">《隐私政策》</Link>和<Link href="/children-privacy" target="_blank">《儿童隐私保护政策》</Link>。</p><div><button type="button" onClick={() => setConsentPrompt(null)}>暂不同意</button><button type="button" onClick={() => { const method = consentPrompt; setConsentOk(true); setConsentPrompt(null); if (method === "phone") { if (phoneMode === "password") void handlePasswordLogin(true); else if (phoneMode === "reset") void handleReset(true); else void handleSmsLogin(true) } else if (pendingWechatNext) window.location.href = pendingWechatNext }}>同意并继续</button></div></section></div>}
    <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />
    {isDevEnv && <div className="support-tip" style={{ marginTop: 24, textAlign: "center" }}>开发模式扫码登录 {devQrDataUrl ? <img src={devQrDataUrl} alt="开发模式登录二维码" style={{ width: 96, height: 96, margin: "8px auto", display: "block" }} /> : null}<a href="/api/auth/dev-login">桌面端一键登录 →</a></div>}
  </>
}
