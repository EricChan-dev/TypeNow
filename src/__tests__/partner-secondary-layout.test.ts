import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const source = (path: string) => readFileSync(resolve(process.cwd(), "src", path), "utf8")
const alipay = source("app/home/partner/alipay/AlipayBindForm.tsx")
const alipayCss = source("app/home/partner/alipay/alipay-bind.css")

// 检查实际声明而不是注释中的 class 名；移动端从对应断点开始取规则。
function declarations(css: string, selector: string, media?: string) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "")
  const region = media ? clean.slice(clean.indexOf(`@media ${media}`)) : clean.split("@media")[0]
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const block = region.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`))?.[1] ?? ""
  return Object.fromEntries(block.split(";").filter((s) => s.includes(":")).map((s) => {
    const index = s.indexOf(":")
    return [s.slice(0, index).trim(), s.slice(index + 1).trim()]
  }))
}

describe("partner secondary layouts", () => {
  it("preserves recruitment pricing, claims, free application and CTA handlers", () => {
    const recruit = source("app/home/partner-recruit-v3/PartnerRecruitV3.tsx")
    for (const contract of [
      'FreePartnerApply triggerClassName="prv3-quiet-link" triggerLabel="申请免费推广权益"',
      '<PartnerCheckoutButton className="prv3-btn prv3-btn--primary">',
      'ATTRIBUTION_LABEL', 'COMMISSION_SETTLEMENT_LABEL', 'PAYBACK_ORDERS',
      'Math.ceil((PARTNER_PLAN?.firstAmount ?? 69900) / PARTNER_COMMISSION_EACH_FEN)',
      'onClick={() => setPerson(i)}', 'onClick={() => setFaq(faq === i ? null : i)}',
      '{alreadyPartner ? null : (', '不做收益承诺', '仅单级推广，无多层级、无团队计酬',
    ]) expect(recruit).toContain(contract)
  })

  it("aligns recruitment track, tokens, compact mobile cards and focus", () => {
    const css = source("app/home/partner-recruit-v3/partner-recruit-v3.css")
    expect(declarations(css, ".prv3")).toMatchObject({ "--track": "1180px", "--gutter": "24px", "--radius": "16px", "--section-gap": "48px" })
    expect(declarations(css, ".prv3")["--brand"]).toBeUndefined()
    expect(declarations(css, ".prv3-back")["max-width"]).toBe("calc(var(--track) + 2 * var(--gutter))")
    expect(declarations(css, ".prv3-sec").padding).toBe("var(--section-gap) var(--gutter) 0")
    expect(declarations(css, ".prv3", "(max-width: 560px)")).toMatchObject({ "--gutter": "16px", "--section-gap": "32px" })
    expect(declarations(css, ".prv3 :is(a, button, input, select, textarea):focus-visible").outline).toBe("2px solid var(--brand)")
    expect(declarations(css, ".prv3-offer").display).toBe("contents")
    expect(declarations(css, ".home-ref-shell .ref-main .ref-mainbox:has(.prv3)", "(max-width: 768px)")).toMatchObject({
      zoom: "1",
      padding: "0",
      background: "transparent",
    })
    expect(declarations(css, ".prv3-shots", "(max-width: 768px)")["scroll-snap-type"]).toBe("x mandatory")
    expect(declarations(css, ".prv3-sticky-bar.is-visible", "(max-width: 768px)")).toMatchObject({
      opacity: "1",
      "pointer-events": "auto",
    })
  })

  it("renders three semantic account status rows without inventing readiness", () => {
    const list = alipay.match(/<dl className="alipay-bind-status-list">([\s\S]*?)<\/dl>/)?.[1]
    expect(list).toBeDefined()
    expect(list?.match(/<dt>/g)).toHaveLength(3)
    expect(list).toContain("账号绑定")
    expect(list).toContain("实名信息")
    expect(list).toContain("分账关系")
    expect(list).toContain("{status.account}")
    expect(list).toContain("{status.realName}")
    expect(list).toContain('status.relation_bound ? "已建立" : status.alipay_ready ? "待建立（下一笔自动重试）" : "等支付宝商户号开通后自动建立"')
  })

  it("preserves load, save payload, rebind and conditional feedback", () => {
    for (const contract of [
      'fetch("/api/partner/alipay", { cache: "no-store" })',
      'method: "POST"', 'body: JSON.stringify({ account, realName })',
      'if (res.ok) setStatus(data)', 'setDone(true)', 'await load()',
      'setStatus({ ...status, bound: false })', 'setAccount("")', 'setRealName("")',
      '换一个账户', '{status?.bound && (', '{(!status?.bound || done) && (',
      'onSubmit={submit}', 'disabled={saving}', '{error &&', '{done && !error &&',
    ]) expect(alipay).toContain(contract)
  })

  it("uses real responsive status CSS and keyboard focus", () => {
    for (const selector of [".alipay-bind-input", ".alipay-bind-submit", ".alipay-bind-link"]) {
      expect(declarations(alipayCss, selector)["min-height"]).toBe("44px")
    }
    expect(declarations(alipayCss, ".alipay-bind-page")["max-width"]).toBe("720px")
    expect(declarations(alipayCss, ".alipay-bind-status-list").display).toBe("grid")
    expect(declarations(alipayCss, ".alipay-bind-card", "(max-width: 640px)")).toMatchObject({ padding: "16px", gap: "12px" })
    expect(declarations(alipayCss, ".alipay-bind-page", "(max-width: 640px)").padding).toBe("20px 16px 56px")
    expect(declarations(alipayCss, ".alipay-bind-page :is(a, button, input):focus-visible").outline).toBe("2px solid var(--brand)")
  })
})
