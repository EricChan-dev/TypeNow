import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 登录页改版（用户 m0xxxx 提的三条）的**接线约束**。
 *
 * 和 captcha-wiring.test.ts 同样的理由：Vitest 是 node 环境、没有 jsdom，跑不起
 * React 组件，浏览器验证又要真起服务。所以这里用源码文本断言，把这三条**用户
 * 明确提出**、却很容易在后续改动中被悄悄改回去的要求钉住：
 *
 *   1. 图形验证码必须是**弹窗**，且在发短信之前校验 —— 不是常驻在验证码输入框下方；
 *   2. 图形和背景都要有多种（不是只有圆圈、只有一张背景）—— 见 slider-captcha.test.ts；
 *   3. 微信扫码那两句话是原文，不能精简成「扫码登录即可」；二维码外面那圈虚线框要去掉。
 *
 * 文本断言在本仓库有先例（security-hardening.test.ts、captcha-wiring.test.ts）。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

const LOGIN_FORM = "src/components/auth/LoginForm.tsx"
const SMS_SLIDER = "src/components/auth/SmsSlider.tsx"
const WECHAT_QR = "src/components/auth/WeChatQRCode.tsx"
const LOGIN_CSS = "src/app/login/login.css"

describe("图形验证码是弹窗，且在发短信之前", () => {
  const slider = stripComments(read(SMS_SLIDER))

  it("用 portal + role=dialog 渲染弹窗（不是常驻控件）", () => {
    expect(slider).toContain("createPortal")
    expect(slider).toContain('role="dialog"')
    expect(slider).toContain('aria-modal="true"')
  })

  it("触发入口是「获取验证码」按钮，且点开前先校验手机号", () => {
    expect(slider).toContain("获取验证码")
    expect(slider).toContain('aria-haspopup="dialog"')
    // 手机号不合法时只提示、不开弹窗（弹窗打开才发现号码不对＝白让用户拖一次）
    expect(slider).toMatch(/if \(invalidPhone\) \{[\s\S]{0,120}return[\s\S]{0,40}\}/)
  })

  it("弹窗打开时锁滚动，Esc 可关，关闭后焦点回到触发按钮", () => {
    expect(slider).toMatch(/Escape/)
    expect(slider).toContain("document.body.style.overflow")
    expect(slider).toContain("triggerRef.current?.focus")
  })

  it("只有服务端判分通过才真的发短信：send-sms 仍在弹窗内的 onVerify 里", () => {
    expect(slider).toContain("/api/auth/send-sms")
    expect(slider).toMatch(/captchaFailed === true/)
  })

  it("登录页把触发按钮放进验证码那一行（不再占一行高度）", () => {
    const form = stripComments(read(LOGIN_FORM))
    // 验证码那一行：label → input → SmsSlider，同一个 <p> 内
    const codeRow = form.slice(form.indexOf("<label>验证码</label>"))
    expect(codeRow).toContain("<SmsSlider")
    expect(codeRow.indexOf("<SmsSlider")).toBeLessThan(codeRow.indexOf("</p>"))
    // 弹窗化之后，表单里不应该再有独立的滑块挂载点
    expect(form).not.toContain("captcha-element")
  })
})

describe("微信扫码文案与二维码外框（用户明确要求）", () => {
  const qr = stripComments(read(WECHAT_QR))

  it("两句原文一字不差地保留", () => {
    expect(qr).toContain("请使用微信扫码关注公众号登录")
    expect(qr).toContain("关注公众号后自动登录，无需手动确认")
  })

  it("没有被精简成「扫码登录即可」", () => {
    expect(qr).not.toContain("扫码登录即可")
  })

  it("二维码外面不再有虚线框", () => {
    const css = stripComments(read(LOGIN_CSS))
    const block = css.slice(
      css.indexOf(".login-ref .content.code .code-box {"),
      css.indexOf(".login-ref .content.code .code-box img"),
    )
    expect(block).not.toContain("dashed")
    expect(block).toContain("background: #f8fafc")
    // 底板不可点，不该给手型光标
    expect(block).not.toContain("cursor: pointer")
  })
})

describe("登录页紫舞台视觉系统契约（用户 m01333 三条）", () => {
  const css = stripComments(read(LOGIN_CSS))
  const page = stripComments(read("src/app/login/page.tsx"))
  const banner = stripComments(read("src/components/auth/LoginBanner.tsx"))
  const form = stripComments(read(LOGIN_FORM))
  const mascots = stripComments(read("src/components/auth/LoginMascots.tsx"))
  const motion = stripComments(read("src/components/auth/LoginMotionShell.tsx"))

  it("左右两栏：左紫渐变舞台 + 右白底 420 表单列", () => {
    expect(css).toContain(".login-ref__stage")
    expect(css).toContain(".login-ref__panel")
    expect(css).toContain("grid-template-columns: minmax(0, 1fr) minmax(0, 1fr)")
    // 舞台渐变用站点品牌蓝三级色阶（对齐 globals.css 的 --brand #2563eb），
    // 不再用参考站的紫色 —— 用户 m02714 要求主题色和站内一致
    expect(css).toContain("--ref-brand-1: #3b82f6")
    expect(css).toContain("--ref-brand-2: #2563eb")
    expect(css).toContain("--ref-brand-3: #1d4ed8")
    expect(css).toContain("var(--ref-brand-2) 52%")
    expect(css).not.toContain("#7c3aed")
    // 表单列固定 420 —— 参考站实测宽，不能被 flex 挤动
    expect(css).toMatch(/\.login-ref \.main_box,[\s\S]{0,240}width: 420px/)
  })

  it("表单列的关键尺寸跟参考站实测一致（隐藏的回归点）", () => {
    // Tab 胶囊 44 高 / 圆角 10-12；输入 48 高 / 边框 #e5e7eb；主按钮 50 高。
    // 用户 m01622 之后这些高度是 vh clamp：满高时仍然是参考站实测的 44/48/50，
    // 矮屏时按高度连续压缩，保证一屏装下、不出现滚动条。
    expect(css).toContain("clamp(38px, 4.6vh, 44px)")
    expect(css).toContain("clamp(42px, 5vh, 48px)")
    expect(css).toContain("clamp(44px, 5.2vh, 50px)")
    expect(css).toContain("--ref-line: #e5e7eb")
    expect(css).toContain("linear-gradient(90deg, #111827 0%, #374151 100%)")
  })

  it("整页固定一屏、不出现滚动条（用户 m01622）", () => {
    // 外壳锁死 100dvh 并裁切，右列自己消化溢出，文档本身永远不动
    expect(css).toMatch(/\.login-motion-shell \{[\s\S]{0,400}height: 100dvh/)
    expect(css).toMatch(/\.login-motion-shell \{[\s\S]{0,400}overflow: hidden/)
    expect(css).toMatch(/\.login-ref__panel \{[\s\S]{0,600}overflow-y: auto/)
    expect(css).toMatch(/\.login-ref__panel \{[\s\S]{0,600}overscroll-behavior: contain/)
    // 舞台与栅格都不再撑出 100dvh
    expect(css).not.toMatch(/\.login-ref__stage \{[\s\S]{0,200}min-height: 100dvh/)
  })

  it("左侧小人是代码画的 DOM，不是参考站的位图资源", () => {
    // 用户 m01675 给的参考站真实实现是一组绝对定位的 div，不是 SVG
    // 类名由 SPECS 里的 key 拼出来，所以断言 key 本身
    for (const name of ["indigo", "dark", "orange", "yellow"]) {
      expect(mascots).toContain(`key: "${name}"`)
    }
    expect(mascots).toContain("login-mascot--${spec.key}")
    // 画布就是参考站那个 550×400 的固定盒子
    expect(css).toMatch(/\.login-ref__mascots-canvas \{[\s\S]{0,200}width: 550px/)
    expect(css).toMatch(/\.login-ref__mascots-canvas \{[\s\S]{0,200}height: 400px/)
    // 不能引用外部图片：插画必须是自己画的
    expect(mascots).not.toContain("<img")
    expect(mascots).not.toMatch(/\.png|\.jpg|\.svg"/)
  })

  it("眼珠跟鼠标实际位置转，身子底边不动地被拽歪（参考站做法）", () => {
    // 是客户端组件：要自己算「每个小人 → 鼠标」的向量
    expect(mascots).toContain('"use client"')
    expect(mascots).toContain("login-mascot__pupil")
    expect(mascots).toContain("login-mascot__eyes")
    // 每个角色用自己的眼珠行做锚点，不是全页统一平移
    expect(mascots).toContain("getBoundingClientRect()")
    expect(mascots).toContain("const dx = pointerX - eyeX")
    expect(mascots).toContain("const dy = pointerY - eyeY")
    // 身体 skew：底边钉住、上半身被拽走（参考站实测就是这个做法）
    expect(mascots).toContain("skewX(")
    expect(css).toMatch(/\.login-mascot \{[\s\S]{0,200}transform-origin: center bottom/)
    expect(css).toMatch(/\.login-mascot \{[\s\S]{0,240}transition: transform 0\.7s ease-in-out/)
    // 眼珠在眼白里被裁住行程
    expect(css).toMatch(/\.login-mascot__eye \{[\s\S]{0,240}overflow: hidden/)
    expect(css).toMatch(/\.login-mascot__pupil \{[\s\S]{0,200}transition: transform 0\.1s ease-out/)
    // 直接写 DOM，不走 React state（否则每次鼠标移动都会重渲染整棵树）
    expect(mascots).toContain(".style.transform =")
    expect(mascots).not.toContain("useState")
    // 只在需要时跑，并且能收干净
    expect(mascots).toContain('matchMedia("(pointer: fine)")')
    expect(mascots).toContain('matchMedia("(prefers-reduced-motion: reduce)")')
    expect(mascots).toContain("cancelAnimationFrame")
    expect(mascots).toContain("removeEventListener")
  })

  it("左栏升级为五大练习模式实时动态展台，且支持小咪伴学引导", () => {
    const showcase = stripComments(read("src/components/common/PracticeModeShowcase.tsx"))
    for (const mode of ["dictation", "puzzle", "fingering", "speaking", "video"]) {
      expect(showcase).toContain(`id: "${mode}"`)
    }
    expect(banner).toContain("<PracticeModeShowcase")
    expect(banner).toContain("login-mimi-companion")
  })

  it("移动端不展示演示舞台，仅保留品牌 Logo 与登录表单且顶部不裁切", () => {
    const mobile = css.slice(css.indexOf("@media (max-width: 767px)"))
    expect(mobile).toContain(".login-ref__stage")
    expect(mobile).toMatch(/\.login-ref__stage \{\s*display: none;/)
    expect(mobile).toMatch(/\.login-ref__panel \{[\s\S]{0,80}align-items: flex-start;/)
    expect(mobile).toContain(".login-ref__mobile-logo")
    expect(page).toContain('className="login-ref__mobile-logo"')
  })

  it("减弱动效：身体、眼珠、嘴全部静止回正", () => {
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"))
    expect(reduced).toContain(".login-mascot")
    expect(reduced).toContain("transform: none !important")
    expect(reduced).toContain("transition: none !important")
    // JS 侧同样不监听：粗指针 / 减弱动效时干脆不挂 pointermove
    expect(mascots).toContain("finePointer.matches && !reducedMotion.matches")
  })

  it("桌面默认扫码，手机号面板提供密码和短信备选", () => {
    expect(page).toContain('initialTab: "wechat"')
    expect(form).toContain('type PhoneMode = "password" | "sms" | "reset"')
    expect(form).toContain('autoComplete="username"')
    expect(form).toContain('"current-password" : "new-password"')
    expect(form).toContain("使用微信扫码登录")
    expect(form).toContain("手机号登录")
    expect(form).toContain("忘记密码")
    expect(form).toContain("返回微信扫码登录")
    expect(form).toMatch(/handleSmsLogin[\s\S]*?router\.push\(afterLogin\)/)
    expect(form).not.toContain('setPhoneMode("set-password")')
    expect(form).toMatch(/handleReset[\s\S]*?nextPath: afterLogin[\s\S]*?trackLoginSuccess\("phone"\)[\s\S]*?router\.push\(safeLoginPath\(data\.nextPath, afterLogin\)\)/)
    expect(form).toContain('invalid_code: "验证码错误或已过期"')
  })

  it("标记新的视觉分区，同时没动登录契约", () => {
    expect(page).toContain('className="login-ref__stage"')
    expect(page).toContain('className="login-ref__panel"')
    expect(page).toContain('src="/brand/icon.png"')
    expect(page).toContain("<LoginBanner />")
    expect(page).toMatch(/className="main_box login-ref__form-card"/)
    expect(banner).toMatch(/className="loginBanner login-ref__banner"/)
    expect(form).toContain('className="login-ref__tabs logintab"')
    expect(form).toContain('className="login-ref__content loginContent"')
    // 认证相关的接线一处不动
    expect(form).toContain("<SmsSlider")
    expect(form).toContain("<ConsentControl")
    expect(form).toContain("onLoginSuccess={handleWechatSuccess}")
    expect(form).toContain("<label>验证码</label>")
    expect(page).toMatch(/autoWechatOAuth=\{wechatInApp && !error\}/)
  })
})
