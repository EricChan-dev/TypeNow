import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { withdrawalRequests } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { eq } from "drizzle-orm"

/**
 * 提现流水的**人工核对标记**。
 *
 *   ✅ 允许：记录「谁在什么时候核对过、核对结论是什么」→ handled_at / handled_note / handled_by
 *   ❌ 禁止：修改 status / amount / wx_transfer_id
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
    .select({
      id: withdrawalRequests.id,
      status: withdrawalRequests.status,
      amount: withdrawalRequests.amount,
      payoutProvider: withdrawalRequests.payoutProvider,
    })
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, id))
    .limit(1)
  if (!existing) return NextResponse.json({ error: "记录不存在" }, { status: 404 })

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
        ? { handledAt: new Date(), handledNote: note || null, handledBy: auth.userId }
        : { handledAt: null, handledNote: null, handledBy: null },
    )
    .where(eq(withdrawalRequests.id, id))

  const [summary] = await db
    .select({
      id: withdrawalRequests.id,
      partnerId: withdrawalRequests.partnerId,
      amount: withdrawalRequests.amount,
      payoutProvider: withdrawalRequests.payoutProvider,
      handledAt: withdrawalRequests.handledAt,
      handledNote: withdrawalRequests.handledNote,
      handledBy: withdrawalRequests.handledBy,
    })
    .from(withdrawalRequests)
    .where(eq(withdrawalRequests.id, id))
    .limit(1)

  await logAdminAction(
    auth,
    {
      action: "handle",
      targetType: "withdrawal",
      targetId: id,
      detail: {
        handled: body.handled,
        note: body.handled ? note || null : null,
        amountFen: existing.amount,
        payoutProvider: existing.payoutProvider,
      },
    },
    request,
  )

  return NextResponse.json({ data: summary ?? null })
}
