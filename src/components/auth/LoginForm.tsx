"use client"

import { useState, useCallback, useEffect } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import { Check, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { track, trackLoginSuccess } from "@/lib/analytics"
import { signOutAction } from "@/app/actions/auth"
import QRCode from "qrcode"
import { WeChatQRCode } from "@/components/auth/WeChatQRCode"
import { WeChatBindModal } from "@/components/auth/WeChatBindModal"
import { ContactModal } from "@/components/auth/ContactModal"
import SmsSlider from "@/components/auth/SmsSlider"

type LoginTab = "wechat" | "phone"

/**
 * 绑定手机号模式（`/login?bind=1`）的文案。
 *
 * 微信登录建号时拿不到手机号，而手机号是唯一能把「微信注册的号」与「手机号注册的号」
 * 认成同一个人的凭据 —— 所以微信登录后必须补上（见 lib/phone-gate 的长说明）。
 *
 * 这里刻意**让登录页的「验证码登录」tab 直接承担绑定**，而不是再造一个只有
 * 绑定时才出现的 UI（用户 m03647 要的也是"登录校验"而不是全局弹窗）。
 * 用户在这个 tab 上本来就要输手机号 + 验证码，操作完全一样，不必再学一套只有
 * 绑定时才出现的 UI（用户 m03647 要的也是"登录校验"而不是全局弹窗）。
 *
 * 差别只有三处：请求打到 /api/auth/bind/phone（绑到当前账号，而不是登录/注册）、
 * 按钮文案、以及不再允许切回微信 tab（切过去只会重新扫码，绕不出绑定）。
 */
const BIND_COPY = {
  tabLocked: true,
  submit: "绑定并继续",
  hint: "微信登录成功。请绑定手机号，之后用微信或手机号都能进同一个账号。",
} as const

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
 * 语义仍是**拦截**：不勾不能提交（`bindMode` 除外 —— 绑定手机号不是注册）。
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
}: {
  /**
   * 首屏登录方式。由**服务端**按 UA 判定后传入（见 app/login/page.tsx）：
   * 以前是客户端挂载后再 matchMedia 切换，于是桌面用户会先看到验证码表单、
   * 再跳成微信二维码 —— 用户反馈的「先只有验证码、然后才出现微信 tab」就是它。
   */
  initialTab?: LoginTab
  /** 触屏主设备：只保留验证码登录（不渲染微信 tab 与二维码面板） */
  touchOnly?: boolean
} = {}) {
  const router = useRouter()
  const searchParams = useSearchParams()

  /**
   * 默认登录方式按设备区分。
   *
   * 微信扫码登录的优势场景是**桌面**——手机一扫即完成。但在手机上，"扫码登录"
   * 反而更麻烦（保存二维码 → 打开微信 → 扫一扫 → 从相册选），短信才是顺手的路径。
   * 而我们的用户绝大多数来自微信、以手机为主，所以「一律默认扫码」会伤到主要人群。
   *
   * SSR 阶段不知道设备形态，因此初值仍是 phone（不会 hydration 报错），
   * 挂载后若判定为桌面再切到微信；用户手动点过 tab 就不再覆盖他的选择。
   */
  /**
   * 绑定手机号模式。
   *
   * 两个入口都会落到这里：
   *   · 服务端跳转 —— 微信回调发现这个账号没手机号，直接 302 到 /login?bind=1
   *     （见 api/auth/wechat/callback），此时 `bind` 在 URL 上；
   *   · 就地切换 —— 用户在**本页**扫码，oa-check 轮询回来说 needsBind，
   *     WeChatQRCode 回调 onNeedsBind 把状态置起来（不必整页跳一次 /login）。
   *
   * 用 state 而不是只读 searchParams，就是因为第二条路径 URL 上并没有 bind。
   * 初值从 URL 取，保证服务端跳转这一路首帧就已是绑定模式（不会闪一下微信 tab）。
   *
   * 2026-10-26：扫码不再进入 bindMode（改弹窗，见 onNeedsBind），setter 已删；
   * bindMode 只剩 /login?bind=1 遗留链接这一条入口，因此只读。
   */
  const [bindMode] = useState(
    () => searchParams.get("bind") === "1",
  )

  /**
   * 当前登录方式。初值来自服务端（按 UA 判定），**首帧就是终态** ——
   * 不再有「挂载后 matchMedia 再切一次」的闪烁。
   */
  const [activeTab, setActiveTab] = useState<LoginTab>(initialTab)
  /**
   * 绑定模式下强制停在「验证码登录」：那是用户唯一的出路。
   * 用派生值而不是 effect 里 setState —— effect 改状态会多一帧、
   * 且会触发 react-hooks/set-state-in-effect。
   */
  const shownTab: LoginTab = bindMode ? "phone" : activeTab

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
  const [consentOk, setConsentOk] = useState(false)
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

  /**
   * 绑定成功后要去的地址（**遗留** `/login?bind=1` 流）。
   *
   * 优先级：URL 上的 ?next=（服务端跳转时把原本要去的地址带了过来）> redirect > /home。
   * 扫码那一路已经不走 bindMode 了（改成弹窗，见 bindModalNext），这里只剩
   * 遗留链接会用到。
   *
   * `next` 与 `redirect` 同样来自 query string、同样必须做站内校验，理由见上面。
   */
  const [bindModalOpen, setBindModalOpen] = useState(false)
  const [bindModalNext, setBindModalNext] = useState<string | null>(null)
  const rawNext = searchParams.get("next")
  const nextFromUrl =
    rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : null
  const afterBind = nextFromUrl ?? redirectTo

  const isDevEnv = process.env.NODE_ENV === "development"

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
      if (
        !touchOnly &&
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
  }, [searchParams, touchOnly])

  /**
   * 发短信改由 SmsSlider 触发：拖动滑块对齐拼图 → 服务端判分（答案只存库）
   * → 通过才发短信。原「点击按钮 → 阿里云弹层 → captchaVerifyCallback 发送」
   * 的整条链路（sendSms / verifyCaptcha / useAliyunCaptcha / 冷却定时器）都
   * 收进 SmsSlider 组件里了，本组件只保留手机号/验证码输入与提交。
   */

  const handleLogin = useCallback(async () => {
    const trimmedPhone = phone.trim()
    const trimmedCode = code.trim()

    if (!trimmedPhone || !trimmedCode) {
      toast.error("请输入手机号和验证码")
      return
    }
    if (!consentOk) {
      // 绑定手机号不是注册行为（账号已存在），不重复要求声明。
      if (!bindMode) {
        toast.error("请先勾选同意用户协议与隐私政策")
        return
      }
    }

    setLoading(true)
    try {
      // 绑定模式打 /api/auth/bind/phone：它把手机号绑到**当前已登录的微信账号**上，
      // 并处理"这个手机号已经有账号"的撞号（把微信身份转过去、切换会话）。
      // 普通登录打 /api/auth/verify-code：按手机号找号或注册新号。
      // 两者校验与限流口径一致，但语义完全不同 —— 打错了要么凭空多一个账号，
      // 要么把用户登进另一个号。
      const endpoint = bindMode ? "/api/auth/bind/phone" : "/api/auth/verify-code"
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: trimmedPhone,
          code: trimmedCode,
          // 服务端据此在新建账号时留痕（见 api/auth/verify-code）。
          policyAgreed: consentOk,
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        toast.error(data.error || (bindMode ? "绑定失败" : "验证码错误"))
        return
      }

      if (bindMode) {
        // switched=true：手机号原本就有账号，已把微信身份转过去并换了会话 ——
        // 用户接下来用的是那个"带历史记录"的账号，而不是刚才的空壳账号
        track("bind_completed", { source: "login_page", switched: Boolean(data.switched) })
        toast.success(
          data.switched ? "已登录你的手机号账号，并把微信绑定到它上面" : "手机号绑定成功",
        )
      } else {
        trackLoginSuccess("phone")
        toast.success("登录成功")
      }
      router.push(afterBind)
      router.refresh()
    } catch {
      toast.error(bindMode ? "绑定失败，请重试" : "登录失败，请重试")
    } finally {
      setLoading(false)
    }
  }, [phone, code, router, afterBind, bindMode, consentOk])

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
 不需要 selector。 */}
      {!touchOnly && !bindMode && (
        <div className="logintab" role="tablist" aria-label="登录方式">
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
          // 绑定模式下禁止切回微信 tab：切过去只会看到二维码，再扫一次也还是
          // 这个没手机号的账号，绕不出绑定。用 disabled 而不是隐藏，
          // 版式一致。样式在 login.css 的 [disabled] 规则里。
          disabled={bindMode}
          title={bindMode ? "请先绑定手机号" : undefined}
          onClick={() => pickTab("wechat")}
        >
          微信登录
        </button>
        </div>
      )}

      {/* 绑定模式的说明。放在 tab 下方、表单上方 —— 用户是被**遗留链接**带进来的
          （/login?bind=1），不解释一句会不知道自己为什么在填手机号。 */}
      {bindMode && (
        <>
          <p className="support-tip" style={{ marginBottom: 8 }}>
            {BIND_COPY.hint}
          </p>
          {/* 逃生口。
              绑定的前提是当前有微信会话（用户是"已登录"状态），而微信 tab
              又被锁住 —— 万一扫错了微信号，不给出口就会卡死在这里。
              登出后回落地页，用户可以用正确的微信号重新登录。 */}
          <p className="support-tip" style={{ marginBottom: 16 }}>
            <button
              type="button"
              onClick={async () => {
                try {
                  await signOutAction()
                } catch {
                  /* 失败也照样回首页 */
                }
                window.location.href = "/"
              }}
            >
              不是我的微信号？退出登录
            </button>
            {/* 软引导出口（2026-10-26）：绑定不再强制，直接进站也能用，
                之后可在 /home/settings 的「账号安全」里补绑。 */}
            <button
              type="button"
              onClick={() => {
                track("bind_skipped", { source: "login_page" })
                router.push(afterBind)
                router.refresh()
              }}
            >
              暂不绑定，直接进入
            </button>
          </p>
        </>
      )}

      <div className="loginContent">
        {/* ── Phone (验证码登录) ── */}
        <div
          role="tabpanel"
          id="login-panel-phone"
          aria-labelledby="login-tab-phone"
          hidden={shownTab !== "phone"}
          className={shownTab === "phone" ? "content on" : "content"}
        >
 {/* ── .form 的高度账（弹窗化之后）───────────────────────────────
 .form 里有 4 个产生盒子的子元素：P(74) · support-tip(18，带 -4/-8 外边距→净 6)
 · P(74) · button.login(48)  → 74+6+74+48 + 3×22(gap) = 268。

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
                  {bindMode
                    ? "用于把微信账号与手机号绑定"
                    : "未注册的手机号登录将自动注册"}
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

            <div className="support-tip">
              如果登录遇到问题
              {/* 用 button 而不是 Link：这里不再跳转到政策页锚点，而是就地打开
                  客服二维码弹窗（原 /privacy#contact 是死锚点，见组件顶部注释）。 */}
              <button type="button" onClick={() => setContactOpen(true)}>
                请联系客服
              </button>
            </div>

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
              onClick={handleLogin}
              // 未勾选协议同意时禁用：这是同意唯一能生效的方式。
              disabled={loading || (!bindMode && !consentOk)}
            >
              {loading && (
                <Loader2
                  aria-hidden
                  className="mr-2 inline-block h-4 w-4 animate-spin align-[-2px]"
                />
              )}
              {bindMode ? BIND_COPY.submit : "立即登录"}
            </button>
          </div>

 {/* .form-control 是 .content 的直接子元素、.form 的兄弟
              （已用 HTML 解析器核验祖先链，不是靠看缩进）。 */}
          <ConsentControl checked={consentOk} onToggle={() => setConsentOk((v) => !v)} />
        </div>

        {/* ── WeChat (微信登录) ──
            触屏主设备不挂载（连 WeChatQRCode 的 oa-check 轮询一起卸载）：
            手机端只有验证码登录一条路，二维码没有存在的场景。 */}
        {!touchOnly && !bindMode && (
        <div
          role="tabpanel"
          id="login-panel-wechat"
          aria-labelledby="login-tab-wechat"
          hidden={shownTab !== "wechat"}
          className={shownTab === "wechat" ? "content code on" : "content code"}
        >
          <WeChatQRCode
            active={shownTab === "wechat"}
            onNeedsBind={(next) => {
              // 扫码成功但账号没绑手机号：就地弹绑定弹窗（2026-10-26 改）。
              //
              // 原先是切到验证码 tab（setBindMode(true)），用户刚看到「登录成功」
              // 就被换成另一张表单，生产数据里他们直接用手机号重新注册了第二个号。
              // 弹窗里写清楚「微信登录成功」，绑定/跳过都是明确的一步。
              // next 是本来要去的 /home 地址（带 login_success 与新人引导），
              // 弹窗里无论绑定还是跳过都落到它。
              setBindModalNext(next)
              setBindModalOpen(true)
            }}
          />
          <ConsentControl checked={consentOk} onToggle={() => setConsentOk((v) => !v)} />
        </div>
        )}
      </div>

      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />

      {/* 扫码成功后的绑定弹窗（软引导，可跳过）。next 是 oa-check 本来要跳的
          /home 地址 —— 无论绑定还是跳过都落到它，「微信登录成功」的提示不丢。 */}
      <WeChatBindModal
        open={bindModalOpen}
        onClose={() => setBindModalOpen(false)}
        afterBindPath={bindModalNext ?? afterBind}
      />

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
