/**
 * 「提现待确认」公众号模板消息 + 一键确认入口。
 *
 * 守两件事：
 *   1. 转账进入 WAIT_USER_CONFIRM 时会发模板消息（模板 42935），字段与跳转地址正确；
 *   2. 从模板消息进来（?confirm=1）会自动拉起微信确认页，而不是让用户自己找按钮。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("待确认收款的模板消息", () => {
  const src = stripComments(read("src/lib/payout/execute.ts"))

  it("使用模板编号 42935 的模板 ID，并允许 env 覆盖", () => {
    expect(src).toContain("YZ0KYLLZFIUU1AEGGZNw3cO5go-4qJjKuFbtRoADeZw")
    expect(src).toContain("WECHAT_OA_TEMPLATE_WITHDRAW_CONFIRM")
  })

  it("字段与模板一致：character_string2（单号）+ amount6（金额）", () => {
    expect(src).toContain("character_string2:")
    expect(src).toContain("amount6:")
  })

  it("跳转地址带 confirm=1，前端据此自动拉起确认页", () => {
    expect(src).toContain("/home/partner?confirm=1")
  })

  it("只在 WAIT_USER_CONFIRM 分支发送，且发送失败不影响出款", () => {
    const confirmIdx = src.indexOf('bill.state === "WAIT_USER_CONFIRM"')
    // 注意区分定义（notifyAwaitingConfirm(）与调用（await notifyAwaitingConfirm(）
    const notifyIdx = src.indexOf("await notifyAwaitingConfirm(")
    expect(confirmIdx).toBeGreaterThan(-1)
    expect(notifyIdx).toBeGreaterThan(confirmIdx)
    // 模板消息失败只记日志，不抛出
    expect(src).toContain("待确认收款模板消息发送失败")
  })
})

describe("模板消息落地页：?confirm=1 自动确认", () => {
  const src = stripComments(read("src/app/home/partner/PartnerDashboard.tsx"))

  it("识别 confirm=1 并自动调用确认流程", () => {
    expect(src).toContain('get("confirm")')
    expect(src).toContain("autoConfirmRef")
    expect(src).toContain("handleConfirmTransfer()")
  })

  it("只自动触发一次，失败回落手动按钮", () => {
    expect(src).toContain("if (autoConfirmRef.current) return")
    // 页面上的手动确认按钮仍在
    expect(src).toContain("确认收款")
  })
})
