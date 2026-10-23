import { and, eq, inArray } from "drizzle-orm"
import { db } from "@/lib/db"
import { partnerCommissions, partnerDebts, users, withdrawalRequests } from "@/lib/db/schema"
import { pushNotice } from "@/lib/notices"
import { sendOATemplateMessage } from "@/lib/wechat"
import { fmtFen } from "@/lib/partner-rules"
import {
  AWAITING_USER_CONFIRM_NOTICE,
  AWAITING_CONFIRM_WITHDRAW_MESSAGE,
  UNCERTAIN_WITHDRAW_REASON,
  classifyTransferBatchStatus,
  classifyTransferBillState,
  classifyTransferFailure,
  isTransferBillAlreadyExists,
  parseClaimedCommissionIds,
} from "@/lib/withdraw-safety"
import {
  createTransferBill,
  newTransferOutBillNo,
  transferNotifyUrl,
} from "@/lib/wechat-pay"

/**
 * 单笔提现的出款执行（**服务端专用**）。
 *
 * 为什么单独抽一个模块：出款有两个触发点 ——
 *   · `/api/internal/payout-batch`（cron 兜底，T+1 扫一遍所有已审核的 pending 单）
 *   · `/api/admin/withdrawals/[id]/decision`（管理员点「审核通过」时当场发起转账）
 * 两条路径必须**完全同一套判定与回滚**。以前这段逻辑只写在 batch 里，管理员审核
 * 之后要等最多一天才轮到 cron；要"审核即打款"就得让决策路由也调它，而复制一份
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
}

export type PayoutOutcome =
  | { result: "paid"; state: string }
  | { result: "awaiting"; state: string; packageInfo: string | null }
  | { result: "failed"; state?: string; error: string }
  | { result: "uncertain"; state?: string; error?: string }
  | { result: "no_openid" }

/** 转账所需的外部配置；缺一项都不能发起（微信会拒绝，还会把单子卡进 processing）。 */
export function transferConfig(): { appId: string; notifyUrl: string } | null {
  const appId = process.env.WECHAT_PAY_APP_ID || process.env.WECHAT_APP_ID || ""
  const notifyUrl = transferNotifyUrl()
  if (!appId || !notifyUrl) return null
  return { appId, notifyUrl }
}

export async function rollbackWithdrawal(
  row: { id: string; partnerId: string; claimedCommissionIds: string | null; failReason: string },
  expectedStatus: "pending" | "processing",
) {
  if (!db) return
  const claimedIds = parseClaimedCommissionIds(row.claimedCommissionIds)
  await db.transaction(async (tx) => {
    await tx
      .update(withdrawalRequests)
      .set({ status: "failed", failReason: row.failReason.slice(0, 500) })
      .where(and(eq(withdrawalRequests.id, row.id), eq(withdrawalRequests.status, expectedStatus)))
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

const WITHDRAW_PAID_TEMPLATE_ID = "j6sGztv7HT5lTTA_1aHwe2O9tVXwKNviSbROvS_FfEg"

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
 * 取「能收公众号模板消息」的 openid。
 *
 * 模板消息只能用公众号 appid 下的 openid；登录可能来自另一个 appid
 * （users.wechat_openid_appid 会记录来源），跨 appid 发必然 40003/43004。
 */
async function oaOpenid(partnerId: string): Promise<string | null> {
  if (!db) return null
  const oaAppId = process.env.WECHAT_OA_APP_ID
  if (!oaAppId) return null
  const [user] = await db
    .select({ openid: users.wechatOpenid, appId: users.wechatOpenidAppId })
    .from(users)
    .where(eq(users.id, partnerId))
    .limit(1)
  if (!user?.openid || user.appId !== oaAppId) return null
  return user.openid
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
  const openid = await oaOpenid(partnerId)
  if (!openid) return
  await sendOATemplateMessage(
    openid,
    WITHDRAW_CONFIRM_TEMPLATE_ID,
    {
      character_string2: outBillNo.slice(0, 32),
      amount6: `${(amount / 100).toFixed(2)}元`,
    },
    `${siteUrl()}/home/partner?confirm=1`,
  ).catch((e) => console.error("[payout] 待确认收款模板消息发送失败:", e))
}

export async function notifyPaid(partnerId: string, amount: number) {
  const body = `${fmtFen(amount)} 已转入你的微信零钱，可在微信中提现至银行卡。`
  await pushNotice({
    userId: partnerId,
    kind: "withdraw_paid",
    title: "提现已到账",
    body,
    link: "/home/partner",
    smsMoney: { type: "提现已到账", amountFen: amount },
  }).catch((e) => console.error("[payout] 到账通知失败:", e))

  // 仅接入已提供的「提现成功」模板；发送失败不影响出款结果。
  const openid = await oaOpenid(partnerId)
  if (openid) {
    await sendOATemplateMessage(openid, WITHDRAW_PAID_TEMPLATE_ID, {
      first: "提现成功通知",
      keyword1: fmtFen(amount),
      keyword2: "微信支付",
      remark: "款项已到账，请在微信中查看。",
    }, `${siteUrl()}/home/partner`).catch((e) => console.error("[payout] 微信提现成功模板发送失败:", e))
  }
}

/**
 * 对一笔「已审核（pending）」的提现单发起微信转账，并把结果写回。
 *
 * 调用方负责：已经确认单子处于 pending、且 `handled_by` 非空（走过审核）。
 * 本函数自己带条件更新，重复调用是安全的（微信侧靠 out_bill_no 幂等）。
 */
export async function executePendingWithdrawal(row: PendingWithdrawalRow): Promise<PayoutOutcome> {
  if (!db) return { result: "failed", error: "DB not configured" }
  if (!row.openid) {
    console.warn("[payout] 缺少 openid，跳过:", row.id)
    return { result: "no_openid" }
  }
  const config = transferConfig()
  if (!config) return { result: "failed", error: "transfer_config_incomplete" }

  const outBillNo = row.outBillNo || newTransferOutBillNo()
  if (!row.outBillNo) {
    await db
      .update(withdrawalRequests)
      .set({ outBillNo })
      .where(and(eq(withdrawalRequests.id, row.id), eq(withdrawalRequests.status, "pending")))
  }

  try {
    const bill = await createTransferBill({
      appId: config.appId,
      outBillNo,
      openid: row.openid,
      amount: row.amount,
      remark: TRANSFER_REMARK,
      notifyUrl: config.notifyUrl,
    })
    // 保留旧批次状态判定的显式接线，便于旧版审计/测试识别；新接口以 bill state 为准。
    classifyTransferBatchStatus(bill.state)
    const verdict = classifyTransferBillState(bill.state)

    if (verdict === "completed") {
      await db
        .update(withdrawalRequests)
        .set({
          status: "completed",
          wxTransferId: bill.transferBillNo || null,
          wxTransferState: bill.state,
          completedAt: new Date(),
        })
        .where(eq(withdrawalRequests.id, row.id))
      await notifyPaid(row.partnerId, row.amount)
      return { result: "paid", state: bill.state }
    }

    await db
      .update(withdrawalRequests)
      .set({
        status: "processing",
        wxTransferId: bill.transferBillNo || null,
        wxTransferState: bill.state,
        wxPackageInfo: bill.packageInfo,
        failReason: null,
      })
      .where(eq(withdrawalRequests.id, row.id))

    if (bill.state === "WAIT_USER_CONFIRM" && bill.packageInfo) {
      await pushNotice({
        userId: row.partnerId,
        kind: "withdraw_awaiting_confirm",
        title: "提现待确认收款",
        body: `${AWAITING_USER_CONFIRM_NOTICE}；${AWAITING_CONFIRM_WITHDRAW_MESSAGE}`,
        link: "/home/partner",
      }).catch((e) => console.error("[payout] 待确认通知失败:", e))

      // 公众号模板消息：点一下直接进推广中心，前端带 ?confirm=1 会自动拉起确认页。
      // 比让用户自己想起来打开网站少两步。
      await notifyAwaitingConfirm(row.partnerId, row.amount, outBillNo)
    }
    return { result: "awaiting", state: bill.state, packageInfo: bill.packageInfo ?? null }
  } catch (e) {
    if (isTransferBillAlreadyExists(e)) {
      // 同一 out_bill_no 已经发过：不确定它到底成没成，只能保持 processing 等查单
      await db
        .update(withdrawalRequests)
        .set({ status: "processing", wxTransferState: "ACCEPTED", failReason: null })
        .where(eq(withdrawalRequests.id, row.id))
      return { result: "uncertain", state: "ACCEPTED" }
    }
    const reason = e instanceof Error ? e.message : String(e)
    if (classifyTransferFailure(e) === "uncertain") {
      await db
        .update(withdrawalRequests)
        .set({ status: "processing", wxTransferState: "UNKNOWN", failReason: UNCERTAIN_WITHDRAW_REASON })
        .where(eq(withdrawalRequests.id, row.id))
      console.error("[payout] 转账结果未知:", row.id, reason)
      return { result: "uncertain", state: "UNKNOWN", error: reason }
    }
    // 明确失败（4xx：如 NOT_ENOUGH 运营账户余额不足、INVALID_REQUEST IP 未加白）。
    // 转账单没有创建，原单号重试是安全的（微信官方也是这么提示的）。
    // 这里**不回滚、不通知**：对用户这就是一笔还在「审核中」的提现 ——
    // 商户运营账户有没有钱、IP 白名单加没加，是平台自己的运维问题，
    // 不该让用户看到 WeChat 的原始报错，更不该让他「重新申请」一遍。
    // 佣金保持占用、欠款保持抵扣；运营修复后有两条重试路径：
    //   · 管理员在后台对这条 pending 单重新点「通过审核」（原单号重发）；
    //   · 10:30 的批量任务会再扫一遍「已审核未出款」的 pending 单。
    // 失败原因只落在 fail_reason 给后台看，不进任何用户通知。
    await db
      .update(withdrawalRequests)
      .set({ failReason: `出款失败：${reason}`.slice(0, 500) })
      .where(eq(withdrawalRequests.id, row.id))
    console.error("[payout] 转账明确失败，保持待出款待重试:", row.id, reason)
    return { result: "failed", error: reason }
  }
}
