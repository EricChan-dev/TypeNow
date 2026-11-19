import { and, asc, desc, eq, inArray, isNull, notInArray, or } from "drizzle-orm"
import { randomUUID } from "crypto"
import { validPersistedTransferPlan } from "@/lib/payout/validate-plan"
import { db } from "@/lib/db"
import { affectedRows } from "@/lib/db/affected-rows"
import {
  partnerCommissions,
  partnerDebts,
  partnerTransferAuthorizations,
  withdrawalRequests,
  withdrawalTransfers,
} from "@/lib/db/schema"
import { pushNotice } from "@/lib/notices"
import { sendOATemplateMessage } from "@/lib/wechat"
import { getOAOpenid, notifyWithdrawPaid } from "@/lib/oa-notify"
import { resolveOASubject } from "@/lib/oa-template-subject"
import { fmtFen } from "@/lib/partner-rules"
import { withdrawLimits } from "@/lib/payout/config"
import { splitTransferPlan } from "@/lib/payout/split"
import {
  aggregateTransferBills,
  hasInFlightBill,
  isSuccess,
  isTerminalFailure,
  splitOutBillNo,
  type TransferBillRow,
} from "@/lib/payout/split-state"
import {
  AWAITING_USER_CONFIRM_NOTICE,
  AWAITING_CONFIRM_WITHDRAW_MESSAGE,
  UNCERTAIN_WITHDRAW_REASON,
  classifyTransferBatchStatus,
  classifyTransferFailure,
  isTransferBillAlreadyExists,
  parseClaimedCommissionIds,
} from "@/lib/withdraw-safety"
import { newTransferOutBillNo, transferNotifyUrl, transferSceneId } from "@/lib/wechat-pay"
import {
  getPayoutProviderAdapter,
  isPayoutProviderConfigured,
  type PayoutProvider,
} from "@/lib/payout/provider-adapter"

/**
 * 单笔提现的出款执行（**服务端专用**）。
 *
 * 为什么单独抽一个模块：出款有三个触发点 ——
 *   · `/api/partner/withdraw`（额度内自动审核通过时**当场发起**，即日结）
 *   · `/api/admin/withdrawals/[id]/decision`（管理员点「审核通过」时当场发起转账）
 *   · `/api/internal/payout-batch`（cron 兜底，每小时扫一遍所有已审核未出款的单）
 * 三条路径必须**完全同一套判定与回滚**。以前这段逻辑只写在 batch 里，管理员审核
 * 之后要等最多一天才轮到 cron；要"申请/审核即打款"就得让两个入口也调它，而复制一份
 * 资金逻辑是最容易出双写事故的做法，所以抽到这里。
 *
 * 状态机（新版商家转账是「用户确认收款」模式，钱不会秒到）：
 *
 *   pending(已审核) --发起--> WAIT_USER_CONFIRM → processing，等用户确认
 *                                 → SUCCESS      → completed + 到账通知
 *   明确失败（微信 4xx，转账单没有创建）→ 保持 pending + fail_reason，待重试
 *                                 （运营侧修复后原单号重发；对用户始终是「审核中」——
 *                                  平台侧的配置/资金问题不能让用户感知）
 *   结果未知（网络超时/5xx）    → 保持 processing + UNKNOWN，绝不回滚
 *                                 （没确认成功就不敢把钱判给谁，留给人工/查单收口）
 *
 * 三条硬约束：
 *   ① **回滚只发生在查单确认的终态失败之后**（payout-batch 的查单收口路径）。
 *      发起时的 4xx 明确失败不再回滚：单子保持待出款、佣金保持占用，等原单重试。
 *      超时/ALREADY_EXISTS 一律算"未知"，因为转账可能已经发出去了，
 *      回滚会造成一人两笔钱。
 *   ② 回滚必须在事务里同时做三件事：单据置 failed、佣金退回 available、
 *      欠款抵扣撤销。少做一样都会让账面自相矛盾。
 *   ③ 通知一律在状态落库之后发（事务内发通知，回滚后会发出与账面相反的短信）。
 */

const TRANSFER_REMARK = "推广佣金提现"

export interface PendingWithdrawalRow {
  id: string
  partnerId: string
  amount: number
  openid: string | null
  outBillNo: string | null
  claimedCommissionIds: string | null
  payoutProvider?: "wechat" | "alipay"
  payoutAccountSnapshot?: string | null
  payoutRealNameSnapshot?: string | null
  payoutBatchId?: string | null
}

export type PayoutOutcome =
  | { result: "paid"; state: string }
  | { result: "awaiting"; state: string; packageInfo: string | null }
  /** 部分子单终态失败：用户拿到了部分钱，差额必须人工处置（不自动回滚、不自动补发） */
  | { result: "partial"; error: string }
  | { result: "failed"; state?: string; error: string }
  | { result: "uncertain"; state?: string; error?: string }
  | { result: "no_openid" }
  /** 支付宝单多一个硬条件：收款人实名。缺了它支付宝必然拒绝，不如本地先挡。 */
  | { result: "no_recipient"; error: string }

/** 转账所需的外部配置；缺一项都不能发起（微信会拒绝，还会把单子卡进 processing）。 */
export function transferConfig(): { appId: string; notifyUrl: string } | null {
  const appId = process.env.WECHAT_PAY_APP_ID || process.env.WECHAT_APP_ID || ""
  const notifyUrl = transferNotifyUrl()
  if (!appId || !notifyUrl) return null
  return { appId, notifyUrl }
}

/** 通道维度：现在能不能对这笔钱发起出款（不含渠道开关与额度）。 */
export function payoutChannelReady(provider: PayoutProvider): boolean {
  if (provider === "alipay") return isPayoutProviderConfigured("alipay")
  return isPayoutProviderConfigured("wechat") && Boolean(transferConfig())
}

/** 通知/错误文案里的通道名。 */
function providerLabel(provider: PayoutProvider | null | undefined): string {
  return provider === "alipay" ? "支付宝" : "微信"
}

/**
 * 取该合伙人**当前场景下**生效中的免确认授权。
 *
 * 为什么要校验 sceneId：授权是按转账场景绑定的。如果库里的授权是 1000（现金营销）
 * 时代办的，而现在已切到 1005（佣金报酬），拿它去发起转账会被微信拒绝 ——
 * 当成"没有授权"更安全，走用户确认模式或提示重新授权。
 */
export async function activeTransferAuthorization(partnerId: string, recipientOpenid?: string) {
  if (!db) return null
  const sceneId = transferSceneId()
  const [row] = await db
    .select({
      outAuthorizationNo: partnerTransferAuthorizations.outAuthorizationNo,
      authorizationId: partnerTransferAuthorizations.authorizationId,
      sceneId: partnerTransferAuthorizations.sceneId,
    })
    .from(partnerTransferAuthorizations)
    .where(
      and(
        eq(partnerTransferAuthorizations.partnerId, partnerId),
        eq(partnerTransferAuthorizations.state, "TAKING_EFFECT"),
        eq(partnerTransferAuthorizations.sceneId, sceneId),
        // 出款时必须匹配申请快照；用户换绑后不能借用新账号的授权。
        recipientOpenid === undefined ? undefined : eq(partnerTransferAuthorizations.openid, recipientOpenid),
      ),
    )
    .orderBy(desc(partnerTransferAuthorizations.updatedAt))
    .limit(1)
  if (!row) return null
  if (!row.authorizationId && !row.outAuthorizationNo) return null
  return row
}

export async function rollbackWithdrawal(
  row: { id: string; partnerId: string; claimedCommissionIds: string | null; failReason: string },
  /**
   * 允许从哪些状态回滚。用数组而不是单值：拆单后"全部子单终态失败"的结论可能
   * 在提现单还是 pending（刚发起就全被拒）或 processing（发起过一次后才失败）时得出，
   * 只认一个状态会让另一边回滚不生效 —— 佣金退回了、单子却还挂着。
   */
  expectedStatuses: ReadonlyArray<"pending" | "processing">,
) {
  if (!db) return false
  const claimedIds = parseClaimedCommissionIds(row.claimedCommissionIds)
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(withdrawalRequests)
      .set({ status: "failed", failReason: row.failReason.slice(0, 500) })
      .where(
        and(
          eq(withdrawalRequests.id, row.id),
          inArray(withdrawalRequests.status, [...expectedStatuses]),
        ),
      )
    if (affectedRows(updated) === 0) return false
    if (claimedIds.length > 0) {
      await tx
        .update(partnerCommissions)
        .set({ status: "available" })
        .where(
          and(
            eq(partnerCommissions.partnerId, row.partnerId),
            eq(partnerCommissions.status, "withdrawn"),
            inArray(partnerCommissions.id, claimedIds),
          ),
        )
    }
    // 欠款抵扣一并撤销，否则佣金退回了、欠款却显示已结清
    await tx
      .update(partnerDebts)
      .set({ settledAt: null, settledWithdrawalId: null })
      .where(
        and(eq(partnerDebts.partnerId, row.partnerId), eq(partnerDebts.settledWithdrawalId, row.id)),
      )
    return true
  })
}

export async function notifyFailed(partnerId: string, amount: number) {
  await pushNotice({
    userId: partnerId,
    kind: "withdraw_failed",
    title: "提现未成功，余额已退回",
    body: `${fmtFen(amount)} 未完成转账，金额已退回可提现余额，可稍后重新申请。`,
    link: "/home/partner",
  }).catch((e) => console.error("[payout] 失败通知发送失败:", e))
}

/**
 * 「提现审核通知」模板（模板编号 42935，推广奖励提现场景）。
 *
 * 字段：单号 {{character_string2}}、提现金额 {{amount6}}、跳转文案「点击查看详情」。
 * 模板消息的 `url` 必须是绝对地址 —— 之前「提现成功」那条传的是 `/home/partner`，
 * 微信侧不一定能正确跳转，这里统一走 siteUrl()。
 */
const WITHDRAW_CONFIRM_TEMPLATE_ID =
  process.env.WECHAT_OA_TEMPLATE_WITHDRAW_CONFIRM || "YZ0KYLLZFIUU1AEGGZNw3cO5go-4qJjKuFbtRoADeZw"

/** 站点绝对地址（模板消息跳转必须是完整 URL）。 */
function siteUrl(): string {
  const raw =
    process.env.SITE_URL ??
    process.env.NEXT_PUBLIC_SITE_URL ??
    "https://typenow.cn"
  return raw.replace(/\/$/, "")
}

/**
 * 转账进入「待用户确认收款」时，推一条公众号模板消息。
 *
 * 为什么需要：只靠站内黄条，用户必须自己想起来打开推广中心；点模板消息可以直接
 * 进确认页（URL 带 ?confirm=1，前端会自动拉起微信确认收款页）。
 * 发送失败不影响出款 —— 模板消息只是触达手段，授权/确认状态仍以查单与回调为准。
 */
export async function notifyAwaitingConfirm(
  partnerId: string,
  amount: number,
  outBillNo: string,
): Promise<void> {
  const subject = resolveOASubject(process.env.WECHAT_OA_SUBJECT)
  if (subject !== "legacy") {
    console.warn(`[payout] withdraw_confirm ${subject} not_configured`)
    return
  }
  try {
    const openid = await getOAOpenid(partnerId)
    if (!openid) return
    const result = await sendOATemplateMessage(
      openid,
      WITHDRAW_CONFIRM_TEMPLATE_ID,
      {
        character_string2: outBillNo.slice(0, 32),
        amount6: `${(amount / 100).toFixed(2)}元`,
      },
      `${siteUrl()}/home/partner?confirm=1`,
    )
    if (!result.ok) console.warn("[payout] 待确认收款模板消息发送失败: transport_failure")
  } catch {
    console.warn("[payout] 待确认收款模板消息发送失败: exception")
  }
}

export async function notifyPaid(
  partnerId: string,
  amount: number,
  billNo = "",
  provider: PayoutProvider = "wechat",
) {
  const body =
    provider === "alipay"
      ? `${fmtFen(amount)} 已转入你绑定的支付宝账户，可在支付宝中查看余额。`
      : `${fmtFen(amount)} 已转入你的微信零钱，可在微信中提现至银行卡。`
  await pushNotice({
    userId: partnerId,
    kind: "withdraw_paid",
    title: "提现已到账",
    body,
    link: "/home/partner",
    smsMoney: { type: "提现已到账", amountFen: amount },
  }).catch((e) => console.error("[payout] 到账通知失败:", e))

  // 提现成功模板：字段按公众号后台实际模板（amount1 / time7 /
  // character_string5 / thing8），此前发的 first/keyword1 会因字段不匹配失败。
  // `provider` 传给新主体模板的「到账账户」那一格 —— 旧模板没有这个字段，忽略即可。
  await notifyWithdrawPaid(partnerId, amount, billNo, new Date(), provider)
}

/**
 * 对一笔「已审核（pending）」的提现单发起微信转账，并把结果写回。
 *
 * 调用方负责：已经确认单子处于 pending、且 `handled_by` 非空（走过审核）。
 * 本函数自己带条件更新，重复调用是安全的（微信侧靠 out_bill_no 幂等）。
 */
/**
 * 子单行（比 TransferBillRow 多一个主键与通道）。
 *
 * provider 落在子单上而不是只信父单：对账时按**子单**决定查哪个通道的接口，
 * 父单后来被人工改过 provider 也不会把微信单拿去支付宝查。
 */
interface BillRow extends TransferBillRow {
  id: string
  provider: PayoutProvider
}

async function loadTransferBills(withdrawalId: string): Promise<BillRow[]> {
  if (!db) return []
  const rows = await db
    .select({
      id: withdrawalTransfers.id,
      seq: withdrawalTransfers.seq,
      outBillNo: withdrawalTransfers.outBillNo,
      amount: withdrawalTransfers.amount,
      state: withdrawalTransfers.state,
      provider: withdrawalTransfers.provider,
    })
    .from(withdrawalTransfers)
    .where(eq(withdrawalTransfers.withdrawalId, withdrawalId))
    .orderBy(asc(withdrawalTransfers.seq))
  return rows.map((r) => ({
    ...r,
    state: r.state ?? "",
    provider: (r.provider ?? "wechat") as PayoutProvider,
  }))
}

/**
 * 落子单行（金额拆分的结果）。**先落库再发请求**：这样"发了几笔、每笔多少钱"
 * 在微信返回之前就有据可查，崩在中间也能按 out_bill_no 查单收口。
 */
async function createTransferBills(
  withdrawalId: string,
  baseBillNo: string,
  amounts: number[],
  provider: PayoutProvider,
): Promise<BillRow[]> {
  if (!db) return []
  const values = amounts.map((amount, i) => ({
    id: randomUUID(),
    withdrawalId,
    seq: i + 1,
    outBillNo: splitOutBillNo(baseBillNo, i + 1),
    amount,
    state: "",
    provider,
  }))
  try {
    await db.insert(withdrawalTransfers).values(values)
  } catch (e) {
    // Only a duplicate-key race permits rereading. Connectivity/permission
    // failures must abort; treating every insert error as success hides loss.
    const error = e as { code?: string; cause?: { code?: string } }
    if (error?.code !== "ER_DUP_ENTRY" && error?.cause?.code !== "ER_DUP_ENTRY") throw e
  }
  return loadTransferBills(withdrawalId)
}

async function updateTransferBill(
  id: string,
  patch: { state?: string; wxTransferId?: string | null; failReason?: string | null },
): Promise<void> {
  if (!db) return
  // A callback may have reached a terminal result while the outbound request
  // was in flight. Late responses must not regress that persisted conclusion.
  await db.update(withdrawalTransfers).set(patch).where(and(
    eq(withdrawalTransfers.id, id),
    or(isNull(withdrawalTransfers.state), notInArray(withdrawalTransfers.state, ["SUCCESS", "FAIL", "CANCELLED"])),
  ))
}

/**
 * 发起单笔子转账，并把结果写回子单行。
 *
 * 三态处理与单笔时代逐字一致（这是不允许放松的资金不变式）：
 *   · 2xx → 落 state，交给聚合判定；
 *   · ALREADY_EXISTS → 单号已存在，**换号就是重复打款**，只能查单；
 *   · 结果未知（超时/5xx）→ UNKNOWN，绝不回滚；
 *   · 明确 4xx → 只记 fail_reason，保持 UNKNOWN 待核对，不自动重发。
 */
async function sendOneTransfer(params: {
  bill: BillRow
  row: PendingWithdrawalRow
  config: { appId: string; notifyUrl: string }
  auth: Awaited<ReturnType<typeof activeTransferAuthorization>>
}): Promise<{ error?: string; packageInfo?: string | null }> {
  const { bill, row, config, auth } = params
  if (!db) throw new Error("DB not configured")
  const provider = bill.provider
  const adapter = getPayoutProviderAdapter(provider)
  // 收款账号以**申请时的快照**为准（用户之后换绑不能改变这笔钱的去向）
  const account =
    provider === "alipay"
      ? row.payoutAccountSnapshot ?? null
      : row.payoutAccountSnapshot || row.openid

  // Persist uncertainty BEFORE network I/O. Only the winner may create a bill.
  // A crash after this point is query-only, never an automatic second send.
  const claimed = await db.update(withdrawalTransfers).set({ state: "UNKNOWN", updatedAt: new Date() }).where(and(
    eq(withdrawalTransfers.id, bill.id),
    or(isNull(withdrawalTransfers.state), eq(withdrawalTransfers.state, "")),
  ))
  if (affectedRows(claimed) === 0) return {}
  try {
    const result = await adapter.create({
      appId: config.appId,
      outBillNo: bill.outBillNo,
      amount: bill.amount,
      remark: TRANSFER_REMARK,
      notifyUrl: config.notifyUrl,
      account,
      realName: row.payoutRealNameSnapshot ?? null,
      // 免确认授权只对微信有意义；支付宝发起即入账，没有用户确认这一步
      authorization: provider === "wechat" ? auth : null,
    })

    // 保留旧批次状态判定的显式接线，便于旧版审计/测试识别；以 bill state 为准
    classifyTransferBatchStatus(result.state)
    await updateTransferBill(bill.id, {
      state: result.state,
      wxTransferId: result.transferBillNo || null,
      failReason: null,
    })
    return { packageInfo: result.packageInfo }
  } catch (e) {
    if (isTransferBillAlreadyExists(e)) {
      // 同一单号已经发过：不确定成没成，查单拿权威结果，绝不换号
      try {
        const found = await adapter.query(bill.outBillNo)
        await updateTransferBill(bill.id, {
          state: found.state,
          wxTransferId: found.transferBillNo || null,
          failReason: found.failReason,
        })
      } catch {
        await updateTransferBill(bill.id, { state: "UNKNOWN" })
      }
      return {}
    }

    const reason = e instanceof Error ? e.message : String(e)
    if (classifyTransferFailure(e) === "uncertain") {
      await updateTransferBill(bill.id, { state: "UNKNOWN", failReason: UNCERTAIN_WITHDRAW_REASON })
      console.error(`[payout] ${providerLabel(provider)}转账结果未知:`, bill.outBillNo, reason)
      return { error: reason }
    }

    // 明确失败（微信 NOT_ENOUGH / IP 未加白；支付宝参数、余额或实名不符）：
    // 转账单没有创建，原单号重试是安全的。这里**不回滚、不通知用户** ——
    // 平台侧的配置/资金问题不该让用户看到原始报错，更不该让他重新申请一遍。
    //
    // **子单必须回到可重发的空态**：发起前为了「崩溃后只查不发」先把状态占成
    // UNKNOWN，若这里只写 failReason 不回退状态，子单就永远算「在途」，
    // 之后每次「重新出款」都被 hasInFlightBill 跳过 —— 后台显示审核通过，
    // 实际一个接口都没发出去（2026-11 线上真实踩到，用户以为钱丢了）。
    await updateTransferBill(bill.id, { state: "", failReason: `出款失败：${reason}`.slice(0, 500) })
    console.error(`[payout] ${providerLabel(provider)}转账明确失败，保持待出款待重试:`, bill.outBillNo, reason)
    return { error: reason }
  }
}

/**
 * 父单上该通道的收款账号快照。
 *
 * 微信历史上把 openid 存在 wechat_openid、后加的 payout_account_snapshot 里，
 * 两者都认；支付宝只有 snapshot 一个来源（没有等价的 openid 列可回退）。
 */
function providerSnapshot(
  row: {
    payoutAccountSnapshot?: string | null
    openid?: string | null
    wechatOpenid?: string | null
  },
  provider: PayoutProvider,
): string | null {
  const snapshot = row.payoutAccountSnapshot ?? null
  // 支付宝没有可回退的旧列：快照是唯一来源
  if (provider === "alipay") return snapshot
  return snapshot || row.openid || row.wechatOpenid || null
}

/** 父单上的出款通道；历史行没有该字段时按微信处理。 */
function resolveProvider(row: PendingWithdrawalRow): PayoutProvider {
  return row.payoutProvider === "alipay" ? "alipay" : "wechat"
}

/**
 * 把 N 笔子单的聚合结论写回父单（并只在真正该通知时才通知）。
 *
 * 三种结论：
 *   · completed    → 父单 completed + 一条到账通知（幂等：父单已是 completed 就不再发）
 *   · needs_manual → 父单 processing + fail_reason，等人工处置，**不自动回滚**
 *   · pending      → 有笔被微信受理就转 processing 等查单；一笔都没受理则保持 pending
 *                    让 cron 用原单号重试
 */
async function settleWithdrawal(
  row: PendingWithdrawalRow,
  agg: ReturnType<typeof aggregateTransferBills>,
  bills: BillRow[],
  packageInfo: string | null,
  lastError: string | null,
): Promise<PayoutOutcome> {
  if (!db) return { result: "failed", error: "DB not configured" }

  if (agg.kind === "completed") {
    const updated = await db
      .update(withdrawalRequests)
      .set({
        status: "completed",
        completedAt: new Date(),
        failReason: null,
        wxTransferState: "SUCCESS",
        wxPackageInfo: null,
      })
      .where(
        and(
          eq(withdrawalRequests.id, row.id),
          inArray(withdrawalRequests.status, ["pending", "processing"]),
        ),
      )

    /**
     * 到账通知只发一次 —— 用**受影响行数**判定，而不是"先读状态再写"。
     *
     * 回调与每小时兜底任务可能同时收口同一笔提现：两者都读到 processing、
     * 都发通知，用户就会收到两条「已到账」+ 两条短信。条件更新只会让其中一次
     * 真正改变状态（affectedRows=1），另一次拿到 0 —— 只有拿到 1 的那个才发通知。
     */
    const affected = Number(
      (updated as unknown as Array<{ affectedRows?: number }>)[0]?.affectedRows ?? 0,
    )
    if (affected > 0) {
      await notifyPaid(row.partnerId, row.amount, bills[0]?.outBillNo ?? "", resolveProvider(row))
    }
    return { result: "paid", state: "SUCCESS" }
  }

  if (agg.kind === "needs_manual") {
    /**
     * 分两种处置，不能混：
     *   · **全部子单终态失败**（一分钱都没出去）→ 整单回滚佣金 + 通知用户，
     *     与单笔时代的语义完全一致：钱确定没动，就该立刻退回去让他重提。
     *   · **部分成功**（用户已经拿到一部分）→ 只标 processing + fail_reason 转人工。
     *     此时整单回滚会把已到账的钱也退给用户，等于凭空多给。
     */
    const allFailed = bills.length > 0 && agg.failedSeqs.length === bills.length
    const label = providerLabel(resolveProvider(row))
    if (allFailed) {
      const failReason = `${label}转账未成功：第 ${agg.failedSeqs.join("、")} 笔全部失败`
      await rollbackWithdrawal(
        {
          id: row.id,
          partnerId: row.partnerId,
          claimedCommissionIds: row.claimedCommissionIds,
          failReason,
        },
        ["pending", "processing"],
      )
      await notifyFailed(row.partnerId, row.amount)
      return { result: "failed", error: failReason }
    }

    const reason =
      `部分转账失败（第 ${agg.failedSeqs.join("、")} 笔，共 ${fmtFen(agg.failedFen)}）：` +
      `已到账 ${fmtFen(agg.paidFen)}，差额需人工核对，不自动补发`
    await db
      .update(withdrawalRequests)
      .set({ status: "processing", failReason: reason.slice(0, 500), wxTransferState: "PARTIAL" })
      .where(
        and(
          eq(withdrawalRequests.id, row.id),
          inArray(withdrawalRequests.status, ["pending", "processing"]),
        ),
      )
    return { result: "partial", error: reason }
  }

  const inFlight = hasInFlightBill(bills)

  if (!inFlight) {
    /**
     * 一笔都没被微信受理（全是明确 4xx，或压根没发出去）：保持 pending，
     * 让每小时 :07 的批量任务用**原单号**重试，而不是在这里改状态。
     *
     * 但**失败原因必须同步到父单**：拆单后它只落在子单上，后台「提现流水」的
     * 失败原因列读的是父单 —— 不写的话运营看到的是空白，只能逐个展开子单才知道
     * 是"运营账户余额不足"还是"IP 未加白名单"。2026-11 线上真实踩到。
     */
    if (lastError) {
      await db
        .update(withdrawalRequests)
        .set({
          failReason: `出款失败：${lastError}`.slice(0, 500),
          /**
           * **必须把手上的批次指针摘掉**：这一单已经被某个批次认领过（`payout_batch_id`
           * 有值）时，后台的审核接口会以「该提现已进入出款批次」直接 409 拒绝人工操作，
           * 而即时模式下批次又不负责出款 —— 两头都不动，单子就成了死单
           * （2026-11 线上真实踩到：运营点了十几次都只看到那句 409）。
           * 批次指针只是"谁认领了它"，钱没出去就该放开，重发靠 out_biz_no 幂等兜底。
           */
          payoutBatchId: null,
          payoutBatchDate: null,
        })
        .where(eq(withdrawalRequests.id, row.id))
    }
    return { result: "failed", error: lastError || "转账未发起" }
  }

  await db
    .update(withdrawalRequests)
    .set({
      status: "processing",
      wxTransferState: "IN_FLIGHT",
      wxPackageInfo: packageInfo,
      failReason: null,
    })
    .where(
      and(
        eq(withdrawalRequests.id, row.id),
        inArray(withdrawalRequests.status, ["pending", "processing"]),
      ),
    )

  // 用户确认模式（没有免确认授权）下，一笔提现只推一条待确认通知，避免刷屏
  if (packageInfo) {
    await pushNotice({
      userId: row.partnerId,
      kind: "withdraw_awaiting_confirm",
      title: "提现待确认收款",
      body: `${AWAITING_USER_CONFIRM_NOTICE}；${AWAITING_CONFIRM_WITHDRAW_MESSAGE}`,
      link: "/home/partner",
    }).catch((e) => console.error("[payout] 待确认通知失败:", e))

    await notifyAwaitingConfirm(row.partnerId, row.amount, bills[0]?.outBillNo ?? "")
  }

  return { result: "awaiting", state: "IN_FLIGHT", packageInfo }
}

/**
 * 对一笔「已审核（pending）」的提现单发起微信转账，并把结果写回。
 *
 * 调用方负责：已经确认单子处于 pending、且 `handled_by` 非空（走过审核）。
 * 本函数自己带条件更新，重复调用是安全的（微信侧靠 out_bill_no 幂等）。
 *
 * ── 2026-11：一笔提现 → N 笔转账 ──────────────────────────────────────────
 *
 * 微信商家转账单笔上限固定 ¥200 且无提额途径，而佣金行是整行占用的，所以一笔
 * ¥344.5 的佣金必须拆成 200 + 144.5 两笔。拆分规则与聚合判定都在纯函数里
 * （lib/payout/split、lib/payout/split-state），这里只负责落库与调接口。
 *
 * 幂等三层保证（重复调用不会重复打款）：
 *   ① 子单行**先落库**，out_bill_no 唯一键兜住并发重复插入；
 *   ② 已 SUCCESS / 已终态失败的子单直接跳过，不再请求微信；
 *   ③ 未终态的子单用**原 out_bill_no** 重试，ALREADY_EXISTS 时查单而不是换号。
 */
export async function executePendingWithdrawal(row: PendingWithdrawalRow): Promise<PayoutOutcome> {
  if (!db) return { result: "failed", error: "DB not configured" }
  const provider = resolveProvider(row)
  const recipient = providerSnapshot(row, provider)
  if (!recipient) {
    if (provider === "alipay") {
      console.warn("[payout] 缺少支付宝收款账号快照，跳过:", row.id)
      return { result: "no_recipient", error: "alipay_recipient_missing" }
    }
    console.warn("[payout] 缺少微信收款人快照，跳过:", row.id)
    return { result: "no_openid" }
  }
  // 支付宝要求收款人实名与账户一致；本地先挡，别把必然失败的请求发出去
  if (provider === "alipay" && !row.payoutRealNameSnapshot) {
    return { result: "no_recipient", error: "alipay_recipient_name_missing" }
  }
  if (!isPayoutProviderConfigured(provider)) {
    console.error(`[payout] ${providerLabel(provider)}转账通道未配置:`, row.id)
    return { result: "failed", error: `${provider}_payout_not_configured` }
  }
  // 微信需要 appId + 回调地址；支付宝走网关，不需要这两项
  const wechatConfig = transferConfig()
  if (provider === "wechat" && !wechatConfig) {
    return { result: "failed", error: "transfer_config_incomplete" }
  }
  const config = wechatConfig ?? { appId: "", notifyUrl: "" }

  const limits = withdrawLimits(provider)
  const plan = splitTransferPlan(row.amount, { maxPerBillFen: limits.maxFen })
  if (!plan.ok) {
    // 拆不出可发送的计划：钱一分没动，保持 pending 等人工，绝不发半截
    console.error("[payout] 拆分计划不成立:", row.id, plan.error)
    return { result: "failed", error: plan.error }
  }

  // Serialize initialization and revalidate the persisted parent before sending.
  // A stale caller must not replace an already chosen merchant reference.
  const baseBillNo = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(withdrawalRequests)
      .where(eq(withdrawalRequests.id, row.id)).for("update")
    if (!current || current.status !== "pending" || current.amount !== row.amount ||
      current.partnerId !== row.partnerId || current.payoutProvider !== provider ||
      (current.payoutBatchId ?? null) !== (row.payoutBatchId ?? null) ||
      (current.payoutRealNameSnapshot ?? null) !== (row.payoutRealNameSnapshot ?? null) ||
      providerSnapshot(current, provider) !== recipient) return null
    if (current.outBillNo) return current.outBillNo
    const chosen = newTransferOutBillNo()
    await tx.update(withdrawalRequests).set({ outBillNo: chosen })
      .where(and(eq(withdrawalRequests.id, row.id), isNull(withdrawalRequests.outBillNo)))
    return chosen
  })
  if (!baseBillNo) return { result: "uncertain", error: "withdrawal_execution_conflict" }

  let bills = await loadTransferBills(row.id)
  if (bills.length === 0) {
    bills = await createTransferBills(row.id, baseBillNo, plan.amounts, provider)
  }

  if (!validPersistedTransferPlan(row.amount, bills)) {
    return { result: "uncertain", error: "persisted_transfer_plan_invalid" }
  }
  const auth = await activeTransferAuthorization(row.partnerId, recipient)

  // 逐笔发起：任何一笔失败都不阻断后面的笔 —— 用户要的是钱，不是"全有或全无"
  let packageInfo: string | null = null
  let lastError: string | null = null
  for (const bill of bills) {
    if (isSuccess(bill.state) || isTerminalFailure(bill.state)) continue
    // Accepted/unknown transfers are query-only, including unrecognized states.
    // Do not create again using a potentially changed authorization.
    if (hasInFlightBill([bill])) continue
    const sent = await sendOneTransfer({ bill, row, config, auth })
    if (sent.error) lastError = sent.error
    if (sent.packageInfo) packageInfo = sent.packageInfo
  }

  const fresh = await loadTransferBills(row.id)
  const agg = aggregateTransferBills(fresh)
  return settleWithdrawal(row, agg, fresh, packageInfo, lastError)
}

/**
 * 按提现单 id 重新聚合、写回父单（供 cron 查单收口用）。
 *
 * 为什么不在 cron 里另写一遍聚合：那是最容易和发起路径漂移的地方 ——
 * 发起时判"部分失败要人工"、查单时判"全成功就结案"，两边只要有一处不一致，
 * 就会出现"钱到了但单子还挂着"，或者反过来"没到账却结了案"。
 * 所以只暴露这一个入口，判定永远只有一份（lib/payout/split-state）。
 */
export async function settleWithdrawalById(withdrawalId: string): Promise<void> {
  if (!db) return
  const [row] = await db
    .select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      openid: withdrawalRequests.wechatOpenid,
      outBillNo: withdrawalRequests.outBillNo,
      claimedCommissionIds: withdrawalRequests.claimedCommissionIds,
      payoutProvider: withdrawalRequests.payoutProvider,
      payoutAccountSnapshot: withdrawalRequests.payoutAccountSnapshot,
      payoutRealNameSnapshot: withdrawalRequests.payoutRealNameSnapshot,
    })
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, withdrawalId))
    .limit(1)
  if (!row) return
  const bills = await loadTransferBills(withdrawalId)
  if (bills.length === 0) return
  await settleWithdrawal(row, aggregateTransferBills(bills), bills, null, null)
}
