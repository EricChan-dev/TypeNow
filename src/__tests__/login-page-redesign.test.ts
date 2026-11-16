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

describe("登录页 Byteworld 视觉系统契约", () => {
  const css = stripComments(read(LOGIN_CSS))
  const page = stripComments(read("src/app/login/page.tsx"))
  const banner = stripComments(read("src/components/auth/LoginBanner.tsx"))
  const form = stripComments(read(LOGIN_FORM))

  it("defines a scoped dark two-zone surface and stable form card", () => {
    expect(css).toContain(".login-motion-shell")
    expect(css).toContain("background: #0b1220")
    expect(css).toContain("grid-template-columns: minmax(0, 1fr) minmax(360px, 420px)")
    expect(css).toContain(".login-ref__form-card")
    expect(css).toContain("transform: none")
    expect(css).toContain("border-radius: 20px")
  })

  it("provides pointer halo, responsive collapse, and reduced-motion fallbacks", () => {
    expect(css).toContain(".login-ref__halo")
    expect(css).toContain("pointer-events: none")
    expect(css).toContain("--login-pointer-x")
    expect(css).toContain("@media (max-width: 767px)")
    expect(css).toContain("@media (prefers-reduced-motion: reduce)")
  })

  it("marks the visual zones without changing auth contracts", () => {
    expect(page).toContain('className="login-ref__brand"')
    expect(page).toMatch(/className="main_box login-ref__form-card"/)
    expect(banner).toMatch(/className="loginBanner login-ref__banner"/)
    expect(form).toContain('className="login-ref__tabs logintab"')
    expect(form).toContain('className="login-ref__content loginContent"')
    expect(form).toContain('<SmsSlider')
    expect(form).toContain('<ConsentControl')
    expect(form).toContain('onLoginSuccess={handleWechatSuccess}')
    expect(form).toContain("<label>验证码</label>")
  })
})
