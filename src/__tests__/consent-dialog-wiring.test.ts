import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// 静态接线回归，不替代真实浏览器交互验收。
const login = readFileSync("src/components/auth/LoginForm.tsx", "utf8")
const purchase = readFileSync("src/app/home/membership/PartnerCheckoutButton.tsx", "utf8")
describe("明确同意弹窗接线", () => {
  it("登录默认未同意，未同意时进入确认而不是发送请求", () => {
    expect(login).toContain("[consentOk, setConsentOk] = useState(false)")
    expect(login).toMatch(/if \(!consentOk && !explicitConsent\) \{\s*setConsentPrompt\("phone"\)\s*return/)
    expect(login).toContain("policyAgreed: consentOk || explicitConsent")
    expect(login).toContain("void handleLogin(true)")
    expect(login).toContain("暂不同意")
  })
  it("微信二维码和自动授权组件仅在同意后挂载", () => {
    expect(login).toContain('{consentOk ? <WeChatQRCode active={shownTab === "wechat"} />')
    expect(login).toContain('setConsentPrompt("wechat")')
  })
  it("购买默认及每次展示都不勾选，确认前不写入同意", () => {
    expect(purchase).toContain("[checked, setChecked] = useState(false)")
    expect(purchase).toContain("setChecked(false)")
    expect(purchase).toContain("if (!checked && !explicitConsent) { setConfirmOpen(true); return }")
    expect(purchase).toContain("void accept(true)")
    expect(purchase).toContain("返回阅读")
  })
})
