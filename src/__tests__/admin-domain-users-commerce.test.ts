import crypto from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import * as alipay from "@/lib/alipay"
import * as feedbackLib from "@/lib/feedback"
import * as wecomKf from "@/lib/wecom-kf"

const ROOT = process.cwd()
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8")
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")

describe("1. 支付宝订阅原路退款与订阅管理升级", () => {
  const savedEnv = { ...process.env }
  const origFetch = globalThis.fetch

  beforeEach(() => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 })
    process.env.ALIPAY_APP_ID = "2021000000000001"
    process.env.ALIPAY_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString()
    process.env.ALIPAY_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" }).toString()
    process.env.ALIPAY_GATEWAY = "https://openapi.alipay.test/gateway.do"
  })

  afterEach(() => {
    process.env = { ...savedEnv }
    globalThis.fetch = origFetch
    vi.restoreAllMocks()
  })

  it("createAlipayRefund 调用 alipay.trade.refund 并正确转换金额与返回 trade_no", async () => {
    expect(typeof (alipay as Record<string, unknown>).createAlipayRefund).toBe("function")
    const createAlipayRefund = (
      alipay as unknown as {
        createAlipayRefund: (params: {
          outTradeNo: string
          outRefundNo: string
          refundFen: number
          reason?: string
        }) => Promise<{ refundId: string; status: "SUCCESS" | "PROCESSING" }>
      }
    ).createAlipayRefund

    let capturedBody = ""
    globalThis.fetch = vi.fn(async (_input, init) => {
      capturedBody = String(init?.body ?? "")
      return new Response(
        JSON.stringify({
          alipay_trade_refund_response: {
            code: "10000",
            msg: "Success",
            trade_no: "2026112022001400001",
            out_trade_no: "TN202611200001",
            refund_fee: "29.00",
            fund_change: "Y",
          },
        }),
        { status: 200 },
      )
    }) as typeof fetch

    const res = await createAlipayRefund({
      outTradeNo: "TN202611200001",
      outRefundNo: "RF-TN202611200001",
      refundFen: 2900,
    })

    expect(res).toEqual({ refundId: "2026112022001400001", status: "SUCCESS" })
    const params = new URLSearchParams(capturedBody)
    expect(params.get("method")).toBe("alipay.trade.refund")
    const biz = JSON.parse(params.get("biz_content") ?? "{}")
    expect(biz).toEqual({
      out_trade_no: "TN202611200001",
      out_request_no: "RF-TN202611200001",
      refund_amount: "29.00",
      refund_reason: "管理员核实后退款",
    })
  })

  it("createAlipayRefund 在网关非 10000 或非法金额时抛清晰错误", async () => {
    const createAlipayRefund = (
      alipay as unknown as {
        createAlipayRefund: (params: {
          outTradeNo: string
          outRefundNo: string
          refundFen: number
          reason?: string
        }) => Promise<{ refundId: string; status: "SUCCESS" | "PROCESSING" }>
      }
    ).createAlipayRefund

    await expect(
      createAlipayRefund({ outTradeNo: "TN1", outRefundNo: "RF-TN1", refundFen: 0 }),
    ).rejects.toThrow(/金额/)

    globalThis.fetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          alipay_trade_refund_response: {
            code: "40004",
            msg: "Business Failed",
            sub_code: "ACQ.SELLER_BALANCE_NOT_ENOUGH",
            sub_msg: "卖家余额不足",
          },
        }),
        { status: 200 },
      ),
    ) as typeof fetch

    await expect(
      createAlipayRefund({ outTradeNo: "TN1", outRefundNo: "RF-TN1", refundFen: 2900 }),
    ).rejects.toThrow(/卖家余额不足|ACQ\.SELLER_BALANCE_NOT_ENOUGH/)
  })

  it("refund.ts 按订单 provider 分流支付宝/微信退款，且退款路由记录审计日志", () => {
    const refundSrc = stripComments(read("src/lib/refund.ts"))
    expect(refundSrc).toContain("provider: paymentOrders.provider")
    expect(refundSrc).toContain('.startsWith("alipay")')
    expect(refundSrc).toContain("createAlipayRefund(")
    expect(refundSrc).toContain("createRefund(")

    const routeSrc = stripComments(read("src/app/api/admin/subscriptions/[id]/refund/route.ts"))
    expect(routeSrc).toContain("logAdminAction")
    expect(routeSrc).toContain('action: "refund"')
    expect(routeSrc).toContain('targetType: "subscription"')
  })

  it("订阅管理列表支持脱敏、多维筛选、退款刷新与渠道动态文案", () => {
    const apiSrc = stripComments(read("src/app/api/admin/subscriptions/route.ts"))
    expect(apiSrc).toContain('searchParams.get("userId")')
    expect(apiSrc).toContain('searchParams.get("plan")')
    expect(apiSrc).toContain("userPhoneMasked: maskPhone(")
    expect(apiSrc).toContain("refundStatus")
    expect(apiSrc).not.toMatch(/data:\s*rows\s*,/)

    const pageSrc = stripComments(read("src/app/admin/subscriptions/page.tsx"))
    expect(pageSrc).toContain('readRangeSelection(filters, "all")')
    expect(pageSrc).toMatch(/invalidate\(|tableQuery\.refetch\(/)
    expect(pageSrc).toContain("CopyPhoneButton")
    expect(pageSrc).toContain("expired_stale: \"default\"")
    expect(pageSrc).toContain("#4F46E5")
    expect(pageSrc).not.toContain("#1677ff")
    expect(pageSrc).toContain("支付宝")
  })
})

describe("2. 推广资格审批附件/实名修复 + 反馈分流防误关保护", () => {
  it("feedback.ts 保留 FEEDBACK_SOURCES 并导出 ADMIN_FEEDBACK_SOURCE_LABELS", () => {
    expect(feedbackLib.FEEDBACK_SOURCES).toEqual(["portal", "learning", "unknown"])
    const adminLabels = (feedbackLib as Record<string, unknown>).ADMIN_FEEDBACK_SOURCE_LABELS as
      | Record<string, string>
      | undefined
    expect(adminLabels).toBeDefined()
    expect(adminLabels?.["partner-apply"]).toBe("推广资格申请")
  })

  it("PartnerApprovalSection 支持站内私有附件预览、身份资料审核、Next Link 与服务端分页", () => {
    const src = stripComments(read("src/components/admin/PartnerApprovalSection.tsx"))
    expect(src).toContain("/api/admin/partner-apply-file/")
    expect(src).toContain("/api/admin/partner-apply-identity/")
    expect(src).toContain("身份资料：")
    expect(src).toContain("<img")
    expect(src).toContain("import Link from \"next/link\"")
    expect(src).not.toContain("<a href={`/admin/users/")
    expect(src).toContain("expertCount")
    expect(src).toContain("strategicCount")
  })

  it("反馈管理支持按来源筛选、自定义日期透传、推广申请防误关及按行 loading", () => {
    const listApi = stripComments(read("src/app/api/admin/feedback/route.ts"))
    expect(listApi).toContain('searchParams.get("source")')
    expect(listApi).toContain("partner-apply")

    const patchApi = stripComments(read("src/app/api/admin/feedback/[id]/route.ts"))
    expect(patchApi).toContain("partner-apply")
    expect(patchApi).toContain("订阅管理")
    expect(patchApi).toContain("status: 400")

    const pageSrc = stripComments(read("src/app/admin/feedback/page.tsx"))
    expect(pageSrc).toContain("ADMIN_FEEDBACK_SOURCE_LABELS")
    expect(pageSrc).toContain('p.set("from", rangeFrom)')
    expect(pageSrc).toContain('p.set("to", rangeTo)')
    expect(pageSrc).toContain("去审批")
    expect(pageSrc).toContain("/admin/subscriptions")
    expect(pageSrc).toContain("savingId")
  })

  it("合伙人审批接口校验 source、补生成邀请码、使用事务并发站内通知；合伙人列表真实分页；实名查看写审计", () => {
    const appApi = stripComments(read("src/app/api/admin/partner-applications/[id]/route.ts"))
    expect(appApi).toContain('"partner-apply"')
    expect(appApi).toContain("generateUniqueInviteCode")
    expect(appApi).toContain(".transaction(")
    expect(appApi).toContain("pushNotice(")

    const partnersApi = stripComments(read("src/app/api/admin/partners/route.ts"))
    expect(partnersApi).toContain("parsePagination")
    expect(partnersApi).toContain("expertCount")
    expect(partnersApi).toContain("strategicCount")

    const identityApi = stripComments(read("src/app/api/admin/partner-apply-identity/[ref]/route.ts"))
    expect(identityApi).toContain("logAdminAction")
    expect(identityApi).toContain('"reveal"')
    expect(identityApi).toContain('"delete"')
    expect(identityApi).toContain('"partner_application"')
  })
})

describe("3. 用户管理、练习记录与时间范围口径修复", () => {
  it("四个列表页默认时间均使用 readRangeSelection(filters, \"all\") 且筛选控件受控", () => {
    for (const rel of [
      "src/app/admin/users/page.tsx",
      "src/app/admin/practice/page.tsx",
      "src/app/admin/payments/page.tsx",
      "src/app/admin/subscriptions/page.tsx",
    ]) {
      const src = stripComments(read(rel))
      expect(src, rel).toContain('readRangeSelection(filters, "all")')
      expect(src, rel).not.toContain("defaultValue={readFilter")
    }
  })

  it("users/route.ts 补齐 phoneMasked 排序与 active=1 时间上界", () => {
    const src = stripComments(read("src/app/api/admin/users/route.ts"))
    expect(src).toContain("phoneMasked:")
    const activeIdx = src.indexOf("if (active)")
    const activeBlock = src.slice(activeIdx, activeIdx + 450)
    expect(activeBlock).toContain("lte(practiceRecords.createdAt, to)")
  })

  it("users/[id] 详情页与接口支持报错提示、会员与权限管理、不刷页更新与跨页钻取", () => {
    const pageSrc = stripComments(read("src/app/admin/users/[id]/page.tsx"))
    expect(pageSrc).toContain("eventFilter ? eventsTotal : (eventsTotal || stats?.eventCount || 0)")
    expect(pageSrc).not.toContain("window.location.reload()")
    expect(pageSrc).toContain("App.useApp()")
    expect(pageSrc).toContain("会员与权限管理")
    expect(pageSrc).toContain('listUrl("/admin/payments"')
    expect(pageSrc).toContain('listUrl("/admin/practice"')
    expect(pageSrc).toContain('listUrl("/admin/subscriptions"')
    expect(pageSrc).toContain("/admin/ai-chats?userId=")

    const apiSrc = stripComments(read("src/app/api/admin/users/[id]/route.ts"))
    expect(apiSrc).toContain("generateUniqueInviteCode")
    expect(apiSrc).toContain("existing.partnerAgreedAt")
  })

  it("UserLearningOverview 响应式列数与课程表横向滚动；practice 页展示句子已下架标签", () => {
    const overviewSrc = stripComments(read("src/components/admin/UserLearningOverview.tsx"))
    expect(overviewSrc).toContain("column={{ xs: 1, sm: 2, lg: 4 }}")
    expect(overviewSrc).toContain('scroll={{ x: "max-content" }}')

    const practiceSrc = stripComments(read("src/app/admin/practice/page.tsx"))
    expect(practiceSrc).toContain("sentenceDeleted")
    expect(practiceSrc).toContain("课程/句子已下架")
  })
})

describe("4. 支付订单、提现流水与隐私脱敏收口", () => {
  it("支付订单接口脱敏手机号、支持 userId/plan/transactionId 搜索并修正时间筛选口径", () => {
    const apiSrc = stripComments(read("src/app/api/admin/payment-orders/route.ts"))
    expect(apiSrc).toContain('searchParams.get("userId")')
    expect(apiSrc).toContain('searchParams.get("plan")')
    expect(apiSrc).toContain("paymentOrders.transactionId")
    expect(apiSrc).toContain("userPhoneMasked: maskPhone(")
    expect(apiSrc).toContain('status === "paid"')
    expect(apiSrc).toContain("paymentOrders.createdAt")

    const pageSrc = stripComments(read("src/app/admin/payments/page.tsx"))
    expect(pageSrc).toContain("CopyPhoneButton")
    expect(pageSrc).toContain("transactionId")
  })

  it("提现写接口脱敏响应并记录审计日志；PUT 写入/清空 handledBy", () => {
    const putSrc = stripComments(read("src/app/api/admin/withdrawals/[id]/route.ts"))
    expect(putSrc).toContain("handledBy: auth.userId")
    expect(putSrc).toContain("handledBy: null")
    expect(putSrc).toContain("logAdminAction")
    expect(putSrc).not.toContain("return NextResponse.json({ data: row })")

    const decisionSrc = stripComments(read("src/app/api/admin/withdrawals/[id]/decision/route.ts"))
    expect(decisionSrc).toContain("logAdminAction")
    expect(decisionSrc).toContain('targetType: "withdrawal"')

    const disposeSrc = stripComments(read("src/app/api/admin/withdrawals/[id]/dispose/route.ts"))
    expect(disposeSrc).toContain("logAdminAction")
    expect(disposeSrc).toContain('targetType: "withdrawal"')
    expect(disposeSrc).not.toContain("return NextResponse.json({ data: full })")
  })

  it("提现列表页消灭 window.prompt、修复多条件合并筛选、支持行级 loading 与汇总刷新", () => {
    const pageSrc = stripComments(read("src/app/admin/withdrawals/page.tsx"))
    expect(pageSrc).not.toContain("window.prompt")
    expect(pageSrc).toContain("applyFilters(")
    expect(pageSrc).toContain("fetchSummary(")
    expect(pageSrc).toContain("/admin/users/${")

    const listApiSrc = stripComments(read("src/app/api/admin/withdrawals/route.ts"))
    expect(listApiSrc).toContain("withdrawalRequests.id")
    expect(listApiSrc).toContain("withdrawalRequests.outBillNo")
    expect(listApiSrc).toContain("users.name")
  })
})

describe("5. 客服工作台修复与体验升级", () => {
  it("normalizeIncomingKfMessage 区分 origin=5 企微接待人员消息并过滤无客户 ID / 纯进会话幽灵事件", () => {
    const normalize = (
      wecomKf as unknown as {
        normalizeIncomingKfMessage?: (
          msg: wecomKf.WecomKfIncomingMessage,
          defaultOpenKfid: string,
        ) => {
          externalUserid: string
          sender: "user" | "auto_reply" | "agent"
          content: string
        } | null
      }
    ).normalizeIncomingKfMessage
    expect(typeof normalize).toBe("function")

    // 1) 企微客户端接待人员发送（origin === 5）-> 记为客服侧而非 user
    const staffMsg = normalize!(
      {
        msgid: "m-staff-1",
        open_kfid: "wk1",
        external_userid: "wmCust1",
        origin: 5,
        msgtype: "text",
        text: { content: "您好，已为您处理" },
      },
      "wk1",
    )
    expect(staffMsg).not.toBeNull()
    expect(staffMsg?.sender).toBe("agent")
    expect(staffMsg?.externalUserid).toBe("wmCust1")

    // 2) 微信客户发送（origin === 3）-> sender = user
    const userMsg = normalize!(
      {
        msgid: "m-user-1",
        open_kfid: "wk1",
        external_userid: "wmCust1",
        origin: 3,
        msgtype: "text",
        text: { content: "请问会员怎么开" },
      },
      "wk1",
    )
    expect(userMsg?.sender).toBe("user")

    // 3) 纯 enter_session 事件或缺失 external_userid -> 跳过，不生成空会话脏行
    expect(
      normalize!(
        {
          msgid: "m-evt-1",
          open_kfid: "wk1",
          origin: 4,
          msgtype: "event",
          event: { event_type: "enter_session", external_userid: "wmCust1" },
        },
        "wk1",
      ),
    ).toBeNull()
    expect(
      normalize!(
        {
          msgid: "m-evt-2",
          open_kfid: "wk1",
          origin: 4,
          msgtype: "event",
          event: { event_type: "session_status_change" },
        },
        "wk1",
      ),
    ).toBeNull()
  })

  it("客服拉取循环最多 5 页、会话列表过滤空外部 ID 且修时区、回复接口记审计、前端防输入法误发与串草稿", () => {
    const pullSrc = stripComments(read("src/app/api/admin/support/pull/route.ts"))
    expect(pullSrc).toContain("hasMore")
    expect(pullSrc).toMatch(/for\s*\(|while\s*\(/)

    const convSrc = stripComments(read("src/app/api/admin/support/conversations/route.ts"))
    expect(convSrc).toContain("external_userid")
    expect(convSrc).toContain("fromDbDateTime")
    expect(convSrc).not.toContain("new Date(r.lastAt).toISOString()")

    const msgApiSrc = stripComments(read("src/app/api/admin/support/messages/route.ts"))
    expect(msgApiSrc).toContain("logAdminAction")
    expect(msgApiSrc).toContain('action: "reply"')
    expect(msgApiSrc).toContain('targetType: "support_message"')

    const pageSrc = stripComments(read("src/app/admin/support/page.tsx"))
    expect(pageSrc).toContain("isComposing")
    expect(pageSrc).toContain("drafts")
    expect(pageSrc).toContain("messages.error")
    expect(pageSrc).toContain("只看有未读")
    expect(pageSrc).toContain("gutter={[16, 16]}")
    expect(pageSrc).toContain('whiteSpace: "nowrap"')
  })
})
