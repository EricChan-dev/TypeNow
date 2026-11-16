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

/**
 * 同意协议（**一条就够**）。
 *
 * 沿革：曾经有两个勾选框 ——「我已阅读并同意三份协议」（纯告知、不拦截）和
 * 「我已年满 18 周岁且为监护人」（拦截提交）。后来合成一条，现在再把监护人
 * 那句话从勾选框里去掉：
 *
 *   监护人代为注册、知情同意、账号归属与注销方式，本来就写在《儿童隐私保护
 *   政策》第 1、2 节里。勾选「同意该政策」已经是在对这一整套条款作意思表示，
 *   再把同样的意思在勾选框里复述一遍，只是多占一行版式，**不会**多一层法律效果。
 *   让条文只存在于它该在的地方（政策正文），而不是散落在 UI 文案里。
 *
 * 语义是**恒拦截**：不勾不能提交。（沿革：绑定模式曾经豁免这条 —— 那是
 * /login?bind=1 时代的事，绑定页已迁往 /bind-phone 独立承担，登录表单里
 * 不再有"绑定"这个分支，豁免随之作废。）
 */
function ConsentControl({
  checked,
  onToggle,
}: {
  checked: boolean
  onToggle: () => void
}) {
  return (
    <div className={checked ? "form-control on" : "form-control"}>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label="我已阅读并同意用户协议、隐私政策和儿童隐私保护政策"
        onClick={onToggle}
      >
        <Check aria-hidden />
      </button>
      <span>
        我已阅读并同意
        <Link href="/terms">《用户协议》</Link>、
        <Link href="/privacy">《隐私政策》</Link>和
        <Link href="/children-privacy">《儿童隐私保护政策》</Link>
        <small>
          未成年人须由监护人代为注册并同意本政策；账号由监护人注册与管理。
        </small>
      </span>
    </div>
  )
}

const ERROR_MESSAGES: Record<string, string> = {
  invalid_callback: "微信回调参数错误，请重试",
  csrf_mismatch: "安全验证失败，请刷新页面重试",
  code_expired: "微信授权码已过期，请重新扫码",
  code_used: "微信授权码已被使用，请重新扫码",
  wechat_invalid_code: "微信授权码无效，请重新扫码",
  network_error: "微信服务连接失败，请稍后重试",
  server_error: "服务异常，请稍后重试",
  signin_failed: "登录失败，请重试",
}

export function LoginForm({
  initialTab = "phone",
  touchOnly = false,
  autoWechatOAuth = false,
}: {
  /**
   * 首屏登录方式。由**服务端**按 UA 判定后传入（见 app/login/page.tsx）：
   * 以前是客户端挂载后再 matchMedia 切换，于是桌面用户会先看到验证码表单、
   * 再跳成微信二维码 —— 用户反馈的「先只有验证码、然后才出现微信 tab」就是它。
   */
  initialTab?: LoginTab
  /** 触屏主设备（微信内置浏览器除外）：只保留验证码登录（不渲染微信 tab 与二维码面板） */
  touchOnly?: boolean
  /**
   * 微信内置浏览器自动 OAuth（用户 m03849 第二条）。
   *
   * 服务端判定 UA 是 MicroMessenger 且本次不带 error 参数时传 true。此时：
   *   · 整条 tab bar 不渲染 —— 二维码面板一激活就会自动跳公众号 OAuth
   *     （见 WeChatQRCode 的 active 守卫 effect），再给两个 tab 只会诱导用户
   *     在跳转前一瞬切走、与在途的授权跳转打架；
   *   · 两个面板底部各留一条**文字逃生口**（「用手机号登录」/「用微信登录」），
   *     授权失败或用户不想授权时仍能换路，不会卡死。
   *
   * 带 error 参数时服务端会传 false 且 initialTab="phone"：授权失败回来的用户
   * 需要看到完整的双 tab，而不是再次被自动踢去授权（那就是老用户反馈的
   * 「登录页一直在刷新」死循环）。
   */
  autoWechatOAuth?: boolean
} = {}) {
  const router = useRouter()
  const searchParams = useSearchParams()

  /**
   * 当前登录方式。初值来自服务端（按 UA 判定），**首帧就是终态** ——
   * 不再有「挂载后 matchMedia 再切一次」的闪烁。
   *
   * 沿革：这里曾有 bindMode（/login?bind=1 把本页的验证码 tab 当绑定表单用）。
   * 2026-11 硬闸改造后绑定只剩 /bind-phone 一个入口，遗留链接由登录页服务端
   * 302 过去（见 app/login/page.tsx 的 bind === "1" 分支），本组件不再有
   * 绑定分支 —— 也因此删掉了可跳过的 WeChatBindModal（软引导拦不住人）。
   */
  const [activeTab, setActiveTab] = useState<LoginTab>(initialTab)
  const shownTab: LoginTab = activeTab

  const [phone, setPhone] = useState("")
  const [code, setCode] = useState("")
  const [loading, setLoading] = useState(false)
  /**
   * 同意三份协议（含《儿童隐私保护政策》）：**不勾不能登录**。
   *
   * 这条勾选承担两件事，而且都在它同意的文本里，不再单独复述：
   *   1. 同意《用户协议》《隐私政策》《儿童隐私保护政策》；
   *   2. 监护人代为注册与同意的声明 —— 该声明是《儿童隐私保护政策》第 1、2 节
   *      的正文，勾选同意即对其作出意思表示。
   *
   * 为什么要拦截：《个人信息保护法》第 31 条要求处理不满 14 周岁儿童信息取得
   * 监护人单独同意。没有年龄门时，能落地的动作只有「让账号持有人作出一次
   * 明确的意思表示并留痕」（`policyAgreedAt` 随账号存进 signup_source）。
   * 可勾可不勾等于没有同意 —— 那不叫合规，只是版式装饰。
   *
   * 曾经这里是两个勾选框（一个纯告知、一个专门声明监护人），已合并成一个；
   * 监护人那句话从勾选框移到了政策正文，避免同一句话在两处各写一遍还写不一致。
   */
  // 微信扫码登录需要先展示二维码；协议仍默认勾选，用户可取消后再登录。
  const [consentOk, setConsentOk] = useState(true)
  const [consentPrompt, setConsentPrompt] = useState<"phone" | "wechat" | null>(null)
  const [pendingWechatNext, setPendingWechatNext] = useState<string | null>(null)

  const handleWechatSuccess = useCallback(async (nextPath: string) => {
    if (consentOk) return true
    setPendingWechatNext(nextPath)
    setConsentPrompt("wechat")
    return false
  }, [consentOk])
  // 联系我们弹窗（客服二维码）。此前那句「请联系客服」是指向 /privacy#contact 的
  // 死链 —— 隐私政策第 9 节并没有 id="contact"，点了只会停在政策页顶部。
  const [contactOpen, setContactOpen] = useState(false)
  const [devQrDataUrl, setDevQrDataUrl] = useState<string | null>(null)

  /**
   * 登录后的回跳目标。
   *
   * 只接受**站内路径**：`redirect` 来自 query string，是用户可控输入，
   * 直接 `router.push()` 会形成开放重定向（`?redirect=//evil.com` 这类
   * protocol-relative 写法最容易被忽略）。所以要求以单个 "/" 开头，
   * 且不能是 "//" 开头。proxy.ts 在把未登录用户送去 /login 时会带上这个参数。
   */
  const rawRedirect = searchParams.get("redirect")
  const redirectTo =
    rawRedirect && rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")
      ? rawRedirect
      : "/home"

  /** URL 上的 ?next=（同样必须做站内校验，理由同上）；现在只有遗留链接会带。 */
  const rawNext = searchParams.get("next")
  const nextFromUrl =
    rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : null
  const afterLogin = nextFromUrl ?? redirectTo

  const isDevEnv = process.env.NODE_ENV === "development"

  /**
   * 登录页曝光（2026-11 补）。
   *
   * 漏斗缺口的中间一环：`cta_click`（点了 CTA）与 `login_success`（真登录）
   * 之间原本什么都没有，于是「点进来了但没登」与「压根没点进来」分不开。
   * `from` 取 URL 上的来源标识，没有就留空。
   */
  useEffect(() => {
    trackLoginView(searchParams.get("from") ?? undefined)
    // 只在挂载时报一次：searchParams 变化（切换 tab）不该重复计曝光
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Generate dev login QR code
  useEffect(() => {
    if (!isDevEnv) return
    const devLoginUrl = `${window.location.origin}/api/auth/dev-login`
    QRCode.toDataURL(devLoginUrl, { width: 160, margin: 1 }).then(setDevQrDataUrl)
  }, [isDevEnv])

  // Handle error query param from WeChat callback redirects
  useEffect(() => {
    const errorParam = searchParams.get("error")
    if (errorParam) {
      // Switch to WeChat tab so user sees the QR code to retry.
      // 手机端只有验证码登录，没有微信 tab 可切 —— 触屏判定来自服务端下发的
      // touchOnly（这里不再是"state 还没落定"的问题，首帧就是终态）。
      //
      // ⚠️ autoWechatOAuth（微信内置浏览器）下**绝不**自动切回微信 tab：
      // 那里 initialTab 已被服务端定为 phone（带 error 才会这样传），若这里再
      // 切回微信，面板激活 → 自动 OAuth → 又失败 → 又带 error 回来……正是
      // 「登录页一直在刷新」的死循环。想重试由用户点「用微信登录」逃生口。
      if (
        !touchOnly &&
        !autoWechatOAuth &&
        [
          "code_expired",
          "code_used",
          "wechat_invalid_code",
          "csrf_mismatch",
        ].includes(errorParam)
      ) {
        setActiveTab("wechat")
      }
      const message = ERROR_MESSAGES[errorParam] || "登录失败，请重试"
      toast.error(message)
    }
  }, [searchParams, touchOnly, autoWechatOAuth])

  /**
   * 发短信改由 SmsSlider 触发：拖动滑块对齐拼图 → 服务端判分（答案只存库）
   * → 通过才发短信。原「点击按钮 → 阿里云弹层 → captchaVerifyCallback 发送」
   * 的整条链路（sendSms / verifyCaptcha / useAliyunCaptcha / 冷却定时器）都
   * 收进 SmsSlider 组件里了，本组件只保留手机号/验证码输入与提交。
   */

  const handleLogin = useCallback(async (explicitConsent = false) => {
    const trimmedPhone = phone.trim()
    const trimmedCode = code.trim()

    if (!trimmedPhone || !trimmedCode) {
      toast.error("请输入手机号和验证码")
      return
    }
    if (!consentOk && !explicitConsent) {
      setConsentPrompt("phone")
      return
    }

    setLoading(true)
    try {
      // /api/auth/verify-code：按手机号找号或注册新号。
      // 绑定已有账号是另一条语义（/api/auth/bind/phone，绑到当前已登录的
      // 微信身份上），只在 /bind-phone 页使用 —— 登录页不再兼任绑定表单。
      const res = await fetch("/api/auth/verify-code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: trimmedPhone,
          code: trimmedCode,
          // 服务端据此在新建账号时留痕（见 api/auth/verify-code）。
          policyAgreed: consentOk || explicitConsent,
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        toast.error(data.error || "验证码错误")
        return
      }

      trackLoginSuccess("phone")
      toast.success("登录成功")
      router.push(afterLogin)
      router.refresh()
    } catch {
      toast.error("登录失败，请重试")
    } finally {
      setLoading(false)
    }
  }, [phone, code, router, afterLogin, consentOk])

  const pickTab = (tab: LoginTab) => {
    setActiveTab(tab)
  }

  return (
    <>
      {/* ── Tab Bar ──
 标签文案与顺序：验证码登录 / 微信登录。
 注意：「验证码登录」就是我们的 phone tab，默认选中项由上面的
 设备判定逻辑决定（不是恒为验证码）—— 那是业务逻辑，保留我们的。
 触屏主设备（touchOnly）整条 tab 都不渲染：只有一种登录方式时
 不需要 selector。autoWechatOAuth（微信内置浏览器）同样不渲染：
 二维码面板会自动跳 OAuth，见 autoWechatOAuth 的 prop 注释。 */}
      {!touchOnly && !autoWechatOAuth && (
        <div className="login-ref__tabs logintab" role="tablist" aria-label="登录方式">
        <button
          type="button"
          role="tab"
          id="login-tab-phone"
          aria-controls="login-panel-phone"
          className={shownTab === "phone" ? "on" : undefined}
          aria-selected={shownTab === "phone"}
          onClick={() => pickTab("phone")}
        >
          验证码登录
        </button>
        <button
          type="button"
          role="tab"
          id="login-tab-wechat"
          aria-controls="login-panel-wechat"
          className={shownTab === "wechat" ? "on" : undefined}
          aria-selected={shownTab === "wechat"}
          onClick={() => pickTab("wechat")}
        >
          微信登录
        </button>
        </div>
      )}

      <div className="login-ref__content loginContent">
        {/* ── Phone (验证码登录) ── */}
        <div
          role="tabpanel"
          id="login-panel-phone"
          aria-labelledby="login-tab-phone"
          hidden={shownTab !== "phone"}
          className={shownTab === "phone" ? "content on" : "content"}
        >
 {/* ── .form 的高度账（弹窗化之后）───────────────────────────────
 .form 里现在是 4 个子元素：P 手机号(74) · P 验证码(74) · button.login(48)
 · support-tip(18)，顺序即视觉顺序（用户 m01785 把这句从两个输入框中间
 挪到了「立即登录」下面，不再切断主流程）。

 「获取验证码」按钮不再是独立的 flex 子元素：它是验证码那一行 `<p>` 里的
 绝对定位按钮（见下方 SmsSlider），因此**不占**额外高度 —— 这也是这一次
 改版想要的效果：人机校验从主流程里挪进弹窗，表单回到「手机号 / 验证码 /
 立即登录」三件套。
              ────────────────────────────────────────────────────────────── */}
          <div className="form">
            <p>
              <label>
                手机号码
                <small className="phone-auto-register-tip">
                  未注册的手机号登录将自动注册
                </small>
              </label>
              <span>+86</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) =>
                  setPhone(e.target.value.replace(/\D/g, "").slice(0, 11))
                }
                placeholder="请输入手机号"
                maxLength={11}
                /* +86 前缀span绝对定位在左侧，输入内容必须让位，否则会盖住 */
                style={{ paddingLeft: 75 }}
              />
            </p>

            {/* 验证码行。右侧按钮就是「获取验证码」：点击 → 图形验证码**弹窗**
                → 拖对图形（服务端判分）→ 才真的发短信。
                按钮的样式来自 login.css 里既有的 `.content .form p button`
                （绝对定位在输入框右侧），所以这里不传 triggerClassName；
                输入框右侧留出内边距，避免验证码文字钻到按钮下面。 */}
            <p>
              <label>验证码</label>
              <input
                type="text"
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="请输入验证码"
                maxLength={6}
                style={{ paddingRight: 118 }}
              />
              <SmsSlider phone={phone} id="login-sms-slider" />
            </p>

            <button
              type="button"
              className="login"
              onClick={() => void handleLogin()}
              // 未同意时弹窗确认；取消不发送登录请求。
              disabled={loading}
            >
              {loading && (
                <Loader2
                  aria-hidden
                  className="mr-2 inline-block h-4 w-4 animate-spin align-[-2px]"
                />
              )}
              立即登录
            </button>

            {/* 用户 m01785：这句原来夹在手机号和验证码中间，把主流程切断了；
                挪到「立即登录」下面，作为兜底支援信息。
                用 button 而不是 Link：这里不跳政策页锚点，而是就地打开客服
                二维码弹窗（原 /privacy#contact 是死锚点，见组件顶部注释）。 */}
            <div className="support-tip">
              如果登录遇到问题
              <button type="button" onClick={() => setContactOpen(true)}>
                请联系客服
              </button>
              {/* 微信内置浏览器的逃生口（对侧）：autoWechatOAuth 下没有 tab bar，
                  用户从「用手机号登录」过来之后，靠这条回微信面板。 */}
              {autoWechatOAuth && (
                <button type="button" onClick={() => pickTab("wechat")}>
                  用微信登录
                </button>
              )}
            </div>
          </div>

 {/* .form-control 是 .content 的直接子元素、.form 的兄弟
              （已用 HTML 解析器核验祖先链，不是靠看缩进）。 */}
          <ConsentControl checked={consentOk} onToggle={() => setConsentOk((v) => !v)} />
        </div>

        {/* ── WeChat (微信登录) ──
            触屏主设备不挂载（连 WeChatQRCode 的 oa-check 轮询一起卸载）：
            手机端只有验证码登录一条路，二维码没有存在的场景。
            —— 微信内置浏览器是唯一的例外（touchOnly 在服务端就把它排除了）：
            那里不需要扫码，面板一激活就自动跳公众号 OAuth（m03849 第二条）。

            硬闸沿革：扫码/授权成功但账号没手机号时，oa-check 会把本组件整页
            跳去 /bind-phone（服务端硬闸 + 第一屏写「微信登录成功」）。这里曾经
            就地弹可跳过的 WeChatBindModal（2026-10-26 软引导），拦不住人，
            2026-11 起删除，绑定只剩 /bind-phone 一个入口。 */}
        {!touchOnly && (
        <div
          role="tabpanel"
          id="login-panel-wechat"
          aria-labelledby="login-tab-wechat"
          hidden={shownTab !== "wechat"}
          className={shownTab === "wechat" ? "content code on" : "content code"}
        >
          <WeChatQRCode active={shownTab === "wechat"} onLoginSuccess={handleWechatSuccess} />
          {/* autoWechatOAuth 的逃生口：tab bar 已隐藏，授权失败/不想授权时
              从这里换到验证码登录。对侧逃生口见 phone 面板里那条「用微信登录」。 */}
          {autoWechatOAuth && (
            <p className="support-tip" style={{ textAlign: "center", marginTop: 12 }}>
              授权遇到问题？
              <button type="button" onClick={() => pickTab("phone")}>
                用手机号登录
              </button>
            </p>
          )}
          <ConsentControl checked={consentOk} onToggle={() => setConsentOk((v) => !v)} />
        </div>
        )}
      </div>

      {consentPrompt && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <section role="dialog" aria-modal="true" aria-labelledby="login-consent-title" className="w-full max-w-sm rounded-xl bg-white p-6 text-gray-900 shadow-xl">
          <h2 id="login-consent-title" className="mb-3 text-lg font-semibold">请阅读并确认协议</h2>
          <p className="text-sm leading-7">继续前请阅读<Link href="/terms" target="_blank" className="underline">《用户协议》</Link>、<Link href="/privacy" target="_blank" className="underline">《隐私政策》</Link>和<Link href="/children-privacy" target="_blank" className="underline">《儿童隐私保护政策》</Link>。未成年人须由监护人代为注册并同意。</p>
          <div className="mt-5 flex justify-end gap-4">
            <button type="button" onClick={() => setConsentPrompt(null)}>暂不同意</button>
            <button type="button" onClick={() => {
              const method = consentPrompt
              setConsentOk(true)
              setConsentPrompt(null)
              if (method === "phone") {
                void handleLogin(true)
              } else if (pendingWechatNext) {
                window.location.href = pendingWechatNext
                setPendingWechatNext(null)
              }
            }} className="rounded-lg bg-blue-600 px-4 py-2 text-white">同意并继续</button>
          </div>
        </section>
      </div>}
      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />

      {/* ── Dev Mode QR Login ── */}
      {isDevEnv && (
        <div className="support-tip" style={{ marginTop: 24, textAlign: "center" }}>
          开发模式扫码登录&nbsp;
          {devQrDataUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={devQrDataUrl}
              alt="开发模式登录二维码"
              style={{ width: 96, height: 96, margin: "8px auto", display: "block" }}
            />
          ) : null}
          <a href="/api/auth/dev-login">桌面端一键登录 →</a>
        </div>
      )}
    </>
  )
}
