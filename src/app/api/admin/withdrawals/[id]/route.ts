import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { withdrawalRequests } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { eq } from "drizzle-orm"

/**
 * 提现流水的**人工核对标记**。
 *
 * 这是这张表在后台唯一的写操作，边界必须写死：
 *
 *   ✅ 允许：记录「谁在什么时候核对过、核对结论是什么」→ handled_at / handled_note
 *   ❌ 禁止：修改 status / amount / wx_transfer_id
 *
 * 原因：`processing` 表示转账结果**未知**。如果后台可以一点按钮把它改成
 * `completed`，就等于"没核对也能让账面变成已打款"，而佣金那边可能早就
 * 因为别的路径被退回过 —— 账面与微信流水一旦脱钩，后续没法对账。
 * 状态只能由真实打款结果（重试 / 人工复核后走资金流程）改变。
 *
 * 请求体：
 *   { handled: true,  note?: "已确认到账，微信流水 xxx" }
 *   { handled: false }  ← 撤销标记（标错了、或需要重新核对）
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  if (!id) return NextResponse.json({ error: "缺少 id" }, { status: 400 })

  let body: { handled?: boolean; note?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
  }

  if (typeof body.handled !== "boolean") {
    return NextResponse.json({ error: "handled 必须是布尔值" }, { status: 400 })
  }
  const note = (body.note ?? "").trim().slice(0, 255)

  const [existing] = await db
    .select({ id: withdrawalRequests.id, status: withdrawalRequests.status })
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, id))
    .limit(1)
  if (!existing) return NextResponse.json({ error: "记录不存在" }, { status: 404 })

  /**
   * pending 单不走这里：它们是「待审核」，要用 /decision 审核通过/驳回/标记已打款。
   * 如果这里也能标"已核对"，会写一个空的 handled_at 却没有 handled_by，
   * 批量出款永远捞不到它 —— 单子看起来处理过了、实际一分钱没发。
   */
  if (existing.status === "pending") {
    return NextResponse.json(
      { error: "待审核的提现单请使用「通过审核 / 驳回 / 标记已打款」" },
      { status: 409 },
    )
  }

  await db
    .update(withdrawalRequests)
    .set(
      body.handled
        ? { handledAt: new Date(), handledNote: note || null }
        : { handledAt: null, handledNote: null },
    )
    .where(eq(withdrawalRequests.id, id))

  const [row] = await db
    .select()
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, id))
    .limit(1)

  return NextResponse.json({ data: row })
}
