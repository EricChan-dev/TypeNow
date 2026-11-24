import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// 静态接线回归，不替代真实浏览器交互验收。
const login = readFileSync("src/components/auth/LoginForm.tsx", "utf8")
const purchase = readFileSync("src/app/home/membership/PartnerCheckoutButton.tsx", "utf8")
describe("明确同意弹窗接线", () => {
  // 2026-11-16 4564ce9b「微信扫码免二次确认」：协议勾选默认 true（用户可取消），
  // 目的是让二维码先可见、扫码即登录，不再卡一次「继续微信登录」。
  // 契约没变的部分：取消勾选后仍必须经确认弹窗，且确认前不发请求。
  it("登录默认勾选同意，取消勾选后进入确认而不是发送请求", () => {
    expect(login).toContain("[consentOk, setConsentOk] = useState(true)")
    // 默认勾选 ≠ 不可撤销：用户仍能取消，取消后走拦截
    expect(login).toContain("<ConsentControl checked={consentOk} onToggle={() => setConsentOk(v => !v)} />")
    expect(login).toMatch(/if\s*\(!consentOk\s*&&\s*!explicitConsent\)\s*\{[\s\S]{0,120}setConsentPrompt\("phone"\)[\s\S]{0,80}return/)
    expect(login).toContain("policyAgreed: consentOk || explicitConsent")
    expect(login).toContain("handlePasswordLogin(true)")
    expect(login).toContain("handleSmsLogin(true)")
    expect(login).toContain("handleReset(true)")
    expect(login).toContain("暂不同意")
  })
  it("微信二维码常挂载，未勾选时由 onLoginSuccess 拦下并弹确认", () => {
    expect(login).toContain('<WeChatQRCode active={activeTab === "wechat"} onLoginSuccess={handleWechatSuccess} />')
    // 同意闸从「挂不挂二维码」挪进了回调：未勾选 → 弹窗 + 返回 false（不登录）
    expect(login).toMatch(/if\s*\(consentOk\)\s*return true[\s\S]{0,120}setPendingWechatNext\(nextPath\)[\s\S]{0,80}setConsentPrompt\("wechat"\)[\s\S]{0,40}return false/)
    expect(login).toContain('setConsentPrompt("wechat")')
    // 确认后接回原跳转目标，否则扫码成功也会停在原地
    expect(login).toContain("window.location.href = pendingWechatNext")
  })
  it("购买默认及每次展示都不勾选，确认前不写入同意", () => {
    expect(purchase).toContain("[checked, setChecked] = useState(false)")
    expect(purchase).toContain("setChecked(false)")
    expect(purchase).toContain("if (!checked && !explicitConsent) { setConfirmOpen(true); return }")
    expect(purchase).toContain("void accept(true)")
    expect(purchase).toContain("返回阅读")
  })
})
