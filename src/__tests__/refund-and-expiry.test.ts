import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { refundNoFor } from "@/lib/refund"

/**
 * 退款 + 过期清理的契约。
 *
 * 两个需求来自用户：
 *   ① "接入退款 API，但只能后台在「订阅管理」里核实后再退，退款要把相应订阅退订"；
 *   ② "expired 优化"。
 *
 * 这一组测试盯的是**容易悄悄退化**的几条：入口只有后台、金额不可由调用方决定、
 * 退款必须同时退订并回扣佣金、PROCESSING 不能提前收权益、
 * 过期清理必须保住 last_expiry_at（否则主动触达的到期挽回永远挑不出人）。
 *
 * vitest 是 node 环境且没有 jsdom，所以组件层只能做源码断言 —— 与项目其它测试一致。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("退款单号", () => {
  it("由订单号派生，稳定且幂等", () => {
    expect(refundNoFor("TN20261017120000123456")).toBe("RF-TN20261017120000123456")
    expect(refundNoFor("TN1")).toBe(refundNoFor("TN1"))
  })

  it("不超过微信 64 字符上限", () => {
    expect(refundNoFor("X".repeat(80)).length).toBeLessThanOrEqual(64)
  })
})

describe("微信退款 API 调用", () => {
  const src = read("src/lib/wechat-pay.ts")

  it("打的是退款接口，且金额字段是 refund/total/CNY", () => {
    const body = src.slice(src.indexOf("export async function createRefund"))
    expect(body).toContain('"/v3/refund/domestic/refunds"')
    expect(body).toContain("refund: params.refundFen")
    expect(body).toContain("total: params.totalFen")
    expect(body).toContain('currency: "CNY"')
  })

  it("金额非法时不下单（>0 且不超过订单金额）", () => {
    const body = src.slice(src.indexOf("export async function createRefund"))
    expect(body).toContain("params.refundFen <= 0 || params.refundFen > params.totalFen")
  })
})

describe("只能后台发起、且只退全额", () => {
  const route = read("src/app/api/admin/subscriptions/[id]/refund/route.ts")
  const lib = read("src/lib/refund.ts")

  it("后台退款接口必须过 requireAdmin", () => {
    expect(route).toContain("requireAdmin()")
    expect(route).toContain("if (auth instanceof NextResponse) return auth")
  })

  it("退款金额取自订单，接口不接受金额参数", () => {
    // 请求体只读 reason；amount 只能来自 order.amount
    expect(route).toContain("body.reason")
    expect(route).not.toMatch(/body\.(amount|refund|fen)/)
    expect(lib).toContain("amount: order.amount")
    expect(lib).toContain("refundFen: order.amount")
  })

  it("已取消的订阅仍可退款（判断依据是订单状态，不是订阅状态）", () => {
    // 先作废订阅、之后才想退钱是真实场景；拦在订阅状态上会让钱再也退不出去
    expect(route).not.toContain('sub.status === "cancelled"')
    // 页面同理：只有"没有关联订单"才禁用
    expect(read("src/app/admin/subscriptions/page.tsx")).not.toContain('r.status === "cancelled"')
  })

  it("只允许对已支付的订单退款", () => {
    expect(lib).toContain('order.status !== "paid"')
  })

  it("failed 的退款允许重试（复用同一退款单号），其余状态一律拒绝", () => {
    const req = lib.slice(lib.indexOf("export async function requestFullRefund"))
    expect(req).toContain('if (existing.status !== "failed")')
    expect(req).toContain("retryRefundId")
    // 重试用 update 清掉上次的失败痕迹，不能 insert 第二条（order_id 唯一）
    expect(req).toMatch(/if \(retryRefundId\) \{\s*\/\//)
  })

  it("同一笔订单只能退一次（唯一键 + 人话错误）", () => {
    expect(lib).toContain("paymentRefunds.orderId")
    expect(lib).toContain("该订单已发起过退款")
    expect(read("db/migrations/00040_payment_refunds.sql")).toContain(
      "UNIQUE KEY uniq_pr_order (order_id)",
    )
  })
})

describe("退款必须同时退订 + 收回权益 + 佣金回扣", () => {
  const lib = read("src/lib/refund.ts")
  const finalize = lib.slice(lib.indexOf("export async function finalizeRefund"))

  it("订单标记 cancelled", () => {
    expect(finalize).toContain("set({ status: \"cancelled\" })")
  })

  it("订阅被取消", () => {
    expect(finalize).toContain("subscriptions.paymentOrderId, orderId")
    expect(finalize).toContain('set({ status: "cancelled", cancelledAt: new Date() })')
  })

  it("未提现佣金抹掉，已提现转欠款（不是一律 clawed_back）", () => {
    expect(finalize).toContain('status: "clawed_back"')
    expect(finalize).toMatch(/status === "withdrawn"/)
    expect(finalize).toContain("insert(partnerDebts)")
  })

  it("会员按**剩余仍有效**的订阅重算，不无脑清零", () => {
    expect(finalize).toContain('eq(subscriptions.status, "active")')
    expect(finalize).toContain("isPro: stillPro ? 1 : 0")
  })

  it("给用户发 refund_completed 站内通知", () => {
    expect(finalize).toContain('kind: "refund_completed"')
  })

  it("PROCESSING 时不提前收权益，等回调", () => {
    const req = lib.slice(lib.indexOf("export async function requestFullRefund"))
    expect(req).toContain('const success = res.status.toUpperCase() === "SUCCESS"')
    // 只有 success 分支才 finalize
    expect(req).toMatch(/if \(success\) \{\s*await finalizeRefund/)
  })
})

describe("REFUND.SUCCESS 回调与管理员路径共用同一段处置", () => {
  const notify = stripComments(read("src/app/api/payment/notify/route.ts"))

  it("调用 finalizeRefund，而不是自己再写一遍", () => {
    expect(notify).toContain("finalizeRefund({ orderId: order.id, userId: order.userId, outTradeNo })")
  })

  it("不再对佣金一律 clawed_back（已提现的要转欠款）", () => {
    expect(notify).not.toContain("partnerCommissions")
    expect(notify).not.toContain('status: "clawed_back"')
  })

  it("仍只认加密 resource（不给伪造退款的明文通道）", () => {
    expect(notify).toContain("Missing resource")
  })

  it("退款流水落 success", () => {
    expect(notify).toContain("paymentRefunds")
    expect(notify).toContain('set({ status: "success" })')
  })
})

describe("expired 清理", () => {
  const sweep = stripComments(read("src/lib/expiry-sweep.ts"))

  it("超时订单 pending → expired", () => {
    expect(sweep).toContain('set({ status: "expired" })')
    expect(sweep).toContain('eq(paymentOrders.status, "pending")')
  })

  it("到期订阅 active → expired", () => {
    expect(sweep).toContain('eq(subscriptions.status, "active")')
  })

  it("回收 is_pro 时必须先抄 last_expiry_at 再置空 pro_expires", () => {
    const block = sweep.slice(sweep.indexOf("export async function clearStaleProFlags"))
    const setStart = block.indexOf(".set({")
    const setBlock = block.slice(setStart, block.indexOf("})", setStart))
    const lastIdx = setBlock.indexOf("lastExpiryAt")
    const nullIdx = setBlock.indexOf("proExpires: null")
    expect(lastIdx).toBeGreaterThanOrEqual(0)
    expect(nullIdx).toBeGreaterThanOrEqual(0)
    // MySQL 单表 UPDATE 从左到右求值，顺序反了就会把 NULL 抄进 last_expiry_at
    expect(lastIdx).toBeLessThan(nullIdx)
  })

  it("只回收 pro_expires 非空的（NULL 表示不设到期的永久会员）", () => {
    expect(sweep).toContain("isNotNull(users.proExpires)")
  })
})

describe("清理的触发点", () => {
  it("下单前清自己的超时订单", () => {
    const src = stripComments(read("src/app/api/payment/create-order/route.ts"))
    expect(src).toContain("expireStaleOrders(session.userId)")
  })

  it("轮询订单状态前也清一次", () => {
    const src = stripComments(read("src/app/api/payment/order-status/route.ts"))
    expect(src).toContain("expireStaleOrders(session.userId)")
  })

  it("全局 sweep 接口 fail-closed 且不接受参数", () => {
    const src = read("src/app/api/internal/order-sweep/route.ts")
    expect(src).toContain("CRON_SECRET")
    expect(src).toContain("secretMatches")
    expect(src).toContain("params_not_allowed")
    expect(src).toContain("runExpirySweep()")
  })

  it("密钥比较复用 lib/cron-secret（两处各写一份必然漂移）", () => {
    expect(read("src/app/api/internal/lifecycle-scan/route.ts")).toContain("@/lib/cron-secret")
    expect(read("src/app/api/internal/order-sweep/route.ts")).toContain("@/lib/cron-secret")
  })

  it("deploy.sh 安装每小时 sweep，且幂等删除旧条目", () => {
    const sh = read("deploy.sh")
    expect(sh).toContain("api/internal/order-sweep")
    expect(sh).toContain("typenow-order-sweep")
    expect(sh).toContain('grep -v -e "api/internal/lifecycle-scan" -e "api/internal/order-sweep"')
  })
})
