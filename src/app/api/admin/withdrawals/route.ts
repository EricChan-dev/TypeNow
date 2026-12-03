import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { withdrawalRequests, withdrawalTransfers, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { parsePagination } from "@/lib/pagination"
import { maskPhone } from "@/lib/mask"
import { deriveWithdrawBatchState } from "@/lib/withdraw-safety"
import { normalizeProvider, PROVIDER_PROVIDERS } from "@/lib/payout-channel"
import { and, asc, desc, eq, inArray, isNotNull, isNull, like, or, sql, type SQL } from "drizzle-orm"

/**
 * 后台「提现流水」列表（只读 + 人工核对标记）。
 *
 * 为什么需要它：`processing` 的意思是"转账请求发出去了、结果未知"
 * （超时 / 5xx / 应答验签失败，见 lib/withdraw-safety.ts）。这个状态必须有人
 * 登录微信商户平台核对，但此前 `withdrawal_requests` 在后台**零引用** ——
 * 只能靠登库 SELECT。这条链路上走的是真钱，缺后台等于永远靠人肉。
 *
 * 设计边界：
 *   · 列表**只读**：状态由真实打款结果决定，后台不能把 failed 改成 completed；
 *   · 唯一的写操作是"标记已人工核对"（handled_at / handled_note），
 *     它只记录核对动作与结论，不动资金状态。核对的结论如果能证明已到账/未到账，
 *     需要走单独的资金处置流程（当前尚未实现，见 docs 待办）。
 *
 * 筛选参数：
 *   status=processing|failed|completed|pending|all（默认 all，但按"待处理优先"排序）
 *   handled=0|1（未核对 / 已核对）
 *   provider=wechat|alipay（出款渠道；2026-11 起新单固定支付宝，存量多为微信）
 *   q=批次号或手机号片段
 *
 * 渠道必须能单独看：微信和支付宝是两套出款后台（微信商家转账 vs 支付宝转账），
 * 对账、查单、余额都分开。此前这条链路的所有文案都写死「微信商户平台」，
 * 支付宝单进来之后运营会被指到错的地方。
 */
export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { searchParams } = new URL(request.url)
  const { pageSize, offset } = parsePagination(searchParams, 20)

  const conditions: SQL[] = []

  const rawStatus = (searchParams.get("status") ?? "").trim()
  const allowed = ["pending", "processing", "completed", "failed"] as const
  type WithdrawStatus = (typeof allowed)[number]
  const status = (allowed as readonly string[]).includes(rawStatus)
    ? (rawStatus as WithdrawStatus)
    : null
  if (status) conditions.push(eq(withdrawalRequests.status, status))

  const rawHandled = (searchParams.get("handled") ?? "").trim()
  if (rawHandled === "0") conditions.push(isNull(withdrawalRequests.handledAt))
  if (rawHandled === "1") conditions.push(isNotNull(withdrawalRequests.handledAt))

  const providerFilter = normalizeProvider((searchParams.get("provider") ?? "").trim())
  if (providerFilter) conditions.push(eq(withdrawalRequests.payoutProvider, providerFilter))

  const q = (searchParams.get("q") ?? "").trim()
  if (q) {
    const likeQ = `%${q}%`
    // 拆单后运营手里常常只有**某一笔**的子单号（来自微信账单），
    // 只搜父单号会查不到，所以把子单号也纳入搜索。
    const childMatch = sql`exists (
      select 1 from withdrawal_transfers wt
      where wt.withdrawal_id = ${withdrawalRequests.id}
        and (wt.out_bill_no like ${likeQ} or wt.wx_transfer_id like ${likeQ})
    )`
    const cond = or(
      like(withdrawalRequests.id, likeQ),
      like(withdrawalRequests.outBillNo, likeQ),
      like(withdrawalRequests.partnerTradeNo, likeQ),
      like(withdrawalRequests.wxTransferId, likeQ),
      like(users.name, likeQ),
      like(users.phone, likeQ),
      childMatch,
    )
    if (cond) conditions.push(cond)
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined

  // 待处理优先：待核对的（processing 且未标记）排最前，其余按时间倒序。
  // 用 SQL 表达式而不是前端排序：翻页时前端排序会导致同样的行重复/漏掉。
  const pendingFirst = sql`CASE
    WHEN ${withdrawalRequests.status} = 'processing' AND ${withdrawalRequests.handledAt} IS NULL THEN 0
    WHEN ${withdrawalRequests.status} = 'failed' AND ${withdrawalRequests.handledAt} IS NULL THEN 1
    ELSE 2 END`

  const rows = await db
    .select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      payoutProvider: withdrawalRequests.payoutProvider,
      status: withdrawalRequests.status,
      failReason: withdrawalRequests.failReason,
      partnerTradeNo: withdrawalRequests.partnerTradeNo,
      wxTransferId: withdrawalRequests.wxTransferId,
      createdAt: withdrawalRequests.createdAt,
      completedAt: withdrawalRequests.completedAt,
      handledAt: withdrawalRequests.handledAt,
      handledNote: withdrawalRequests.handledNote,
      partnerName: users.name,
      partnerPhone: users.phone,
    })
    .from(withdrawalRequests)
    .leftJoin(users, eq(users.id, withdrawalRequests.partnerId))
    .where(where)
    .orderBy(pendingFirst, desc(withdrawalRequests.createdAt))
    .limit(pageSize)
    .offset(offset)

  /**
   * 子单（拆单后的每一笔）。**批量查**而不是逐行查：这一页 20 行，
   * 逐行查就是 20 次往返，后台本来就慢。
   */
  const transfersByWithdrawal = new Map<string, Array<{
    seq: number; outBillNo: string; amount: number; state: string | null
    wxTransferId: string | null; failReason: string | null
  }>>()
  if (rows.length > 0) {
    const children = await db
      .select({
        withdrawalId: withdrawalTransfers.withdrawalId,
        seq: withdrawalTransfers.seq,
        outBillNo: withdrawalTransfers.outBillNo,
        amount: withdrawalTransfers.amount,
        state: withdrawalTransfers.state,
        wxTransferId: withdrawalTransfers.wxTransferId,
        failReason: withdrawalTransfers.failReason,
      })
      .from(withdrawalTransfers)
      .where(inArray(withdrawalTransfers.withdrawalId, rows.map((r) => r.id)))
      .orderBy(asc(withdrawalTransfers.seq))
    for (const c of children) {
      const list = transfersByWithdrawal.get(c.withdrawalId) ?? []
      list.push({
        seq: c.seq,
        outBillNo: c.outBillNo,
        amount: c.amount,
        state: c.state,
        wxTransferId: c.wxTransferId,
        failReason: c.failReason,
      })
      transfersByWithdrawal.set(c.withdrawalId, list)
    }
  }

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)` })
    .from(withdrawalRequests)
    .leftJoin(users, eq(users.id, withdrawalRequests.partnerId))
    .where(where)

  /** 顶部统计：让管理员一眼看到"还有几笔要核对"，而不是逐页翻。 */
  const [counts] = await db
    .select({
      pendingReview: sql<number>`sum(case when ${withdrawalRequests.status} = 'processing' and ${withdrawalRequests.handledAt} is null then 1 else 0 end)`,
      failedUnhandled: sql<number>`sum(case when ${withdrawalRequests.status} = 'failed' and ${withdrawalRequests.handledAt} is null then 1 else 0 end)`,
      // awaitingConfirm / uncertain 是 pendingReview（processing 且未核对）的
      // 两个子桶，SQL 判据与 deriveWithdrawBatchState 的 TS 判据语义等价
      // （有单号 trim 非空 且 无原因 trim 非空 → awaiting_confirm，其余 → uncertain），
      // 且同样只数未核对行：页头 Alert 的「其中 N 笔待微信确认、M 笔结果未知」
      // 才能和标题数、CTA「只看待核对」对上账（已核对行不再计入）。
      // 微差：TS 对 status 也做 trim，SQL 直接比 enum——status 是 NOT NULL
      // 枚举列，不可能带空白，等价成立。两列谓词互补，改一处必须同步另一处。
      awaitingConfirm: sql<number>`sum(case when ${withdrawalRequests.status} = 'processing' and ${withdrawalRequests.handledAt} is null and ${withdrawalRequests.wxTransferId} is not null and trim(${withdrawalRequests.wxTransferId}) <> '' and (${withdrawalRequests.failReason} is null or trim(${withdrawalRequests.failReason}) = '') then 1 else 0 end)`,
      uncertain: sql<number>`sum(case when ${withdrawalRequests.status} = 'processing' and ${withdrawalRequests.handledAt} is null and not (${withdrawalRequests.wxTransferId} is not null and trim(${withdrawalRequests.wxTransferId}) <> '' and (${withdrawalRequests.failReason} is null or trim(${withdrawalRequests.failReason}) = '')) then 1 else 0 end)`,
      completed: sql<number>`sum(case when ${withdrawalRequests.status} = 'completed' then 1 else 0 end)`,
      totalAmount: sql<number>`coalesce(sum(${withdrawalRequests.amount}), 0)`,
    })
    .from(withdrawalRequests)

  /**
   * 分渠道累计（不受筛选影响）。
   *
   * 与上面的 `counts` 同一种语义：它回答「微信和支付宝各自出了多少钱、
   * 还有多少没过账」，是**存量快照**而不是当前筛选的结果。跟着筛选变会让
   * 「已到账 ¥X」在切一下状态后缩水，那是最容易被误读成"钱丢了"的一种飘移。
   * 渠道 × 状态两维分组在这里做一次，前端按渠道拼装，不再各写一遍 SQL 口径。
   */
  const providerRows = await db
    .select({
      provider: withdrawalRequests.payoutProvider,
      status: withdrawalRequests.status,
      n: sql<number>`COUNT(*)`,
      fen: sql<number>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
    })
    .from(withdrawalRequests)
    .groupBy(withdrawalRequests.payoutProvider, withdrawalRequests.status)

  // 两个渠道**恒定出现**（没有单子也返回 0），前端不必再判空；
  // 库里可能存在的未知值单独兜底，避免悄悄吞钱。
  type ProviderBucket = { count: number; fen: number }
  const emptyBucket = (): ProviderBucket => ({ count: 0, fen: 0 })
  const byProvider: Record<string, {
    total: ProviderBucket
    completed: ProviderBucket
    pending: ProviderBucket
    processing: ProviderBucket
    failed: ProviderBucket
  }> = {}
  for (const key of PROVIDER_PROVIDERS) {
    byProvider[key] = {
      total: emptyBucket(),
      completed: emptyBucket(),
      pending: emptyBucket(),
      processing: emptyBucket(),
      failed: emptyBucket(),
    }
  }
  for (const r of providerRows) {
    const key = String(r.provider)
    const n = Number(r.n ?? 0)
    const fen = Number(r.fen ?? 0)
    const bucket = byProvider[key] ?? (byProvider[key] = {
      total: emptyBucket(),
      completed: emptyBucket(),
      pending: emptyBucket(),
      processing: emptyBucket(),
      failed: emptyBucket(),
    })
    bucket.total.count += n
    bucket.total.fen += fen
    // pending + processing 都是"还没出款"，与页头 counts 的 pendingReview 口径一致
    const slot = r.status === "completed" ? bucket.completed
      : r.status === "pending" ? bucket.pending
      : r.status === "processing" ? bucket.processing
      : bucket.failed
    slot.count += n
    slot.fen += fen
  }

  return NextResponse.json({
    data: rows.map((r) => ({
      ...r,
      partnerPhone: maskPhone(r.partnerPhone),
      // 前端要判断"待核对"就直接用它，避免两边各写一遍条件
      needsReview:
        (r.status === "processing" || r.status === "failed") && r.handledAt == null,
      // processing 子状态（纯展示）：awaiting_confirm=微信已受理待确认；
      // uncertain=结果未知。判据单点在 src/lib/withdraw-safety.ts 的
      // deriveWithdrawBatchState —— 注意与同文件里 classifyTransferBatchStatus
      // 返回的 awaiting_confirmation（微信批次受理态）不是一回事：前者是
      // 单据展示子状态，后者决定资金侧文案与处置。
      batchState: deriveWithdrawBatchState(r.status, r.wxTransferId, r.failReason),
      /**
       * 拆单后的每一笔。运营核对时必须能拿到**失败的某一笔**的 out_bill_no 去
       * 微信商户平台查，只给父单号是查不出来的（父单号不是转账单号）。
       * 历史单笔提现没有子单行，这里为空数组，前端按"未拆单"展示。
       */
      transfers: transfersByWithdrawal.get(r.id) ?? [],
    })),
    total: Number(total ?? 0),
    summary: {
      pendingReview: Number(counts?.pendingReview ?? 0),
      failedUnhandled: Number(counts?.failedUnhandled ?? 0),
      awaitingConfirm: Number(counts?.awaitingConfirm ?? 0),
      uncertain: Number(counts?.uncertain ?? 0),
      completed: Number(counts?.completed ?? 0),
      totalAmount: Number(counts?.totalAmount ?? 0),
    },
    /** 分渠道累计快照，键为 wechat / alipay（见 lib/payout-channel） */
    byProvider,
  })
}
