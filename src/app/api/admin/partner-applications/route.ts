import { NextResponse } from "next/server"
import { and, asc, eq, inArray } from "drizzle-orm"
import { db } from "@/lib/db"
import { userFeedback, users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { maskPhone } from "@/lib/mask"
import { OPEN_FEEDBACK_STATUSES } from "@/lib/feedback"

/**
 * 后台「推广资格申请」待办列表。
 *
 * 申请没有单独建表：`api/partner/apply` 把材料写进 `user_feedback`
 * （source='partner-apply'），理由见那个接口的文件头（低频、人工审核、
 * 不值得为此加一次生产库 DDL）。
 *
 * 之前这些申请只出现在「反馈管理」里，运营得自己去筛 source 才找得到；
 * 用户要求把审批搬进订阅管理，所以这里做一个**窄接口**：只吐待处理的申请，
 * 字段只够审批评判用（说明全文 + 附件链接 + 申请人身份），不做通用分页。
 *
 * 排序用**最早提交在前**：这是队列不是信息流，否则老申请永远排在最后一页。
 */
export async function GET() {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const rows = await db
    .select({
      id: userFeedback.id,
      userId: userFeedback.userId,
      content: userFeedback.content,
      status: userFeedback.status,
      createdAt: userFeedback.createdAt,
      name: users.name,
      phone: users.phone,
      isPartner: users.isPartner,
      partnerTier: users.partnerTier,
    })
    .from(userFeedback)
    .leftJoin(users, eq(users.id, userFeedback.userId))
    .where(
      and(
        eq(userFeedback.source, "partner-apply"),
        inArray(userFeedback.status, OPEN_FEEDBACK_STATUSES),
      ),
    )
    .orderBy(asc(userFeedback.createdAt))

  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      name: r.name ?? null,
      // 后台列表一律脱敏：审批看的是材料，不需要完整号码
      phone: maskPhone(r.phone),
      content: r.content,
      status: r.status,
      createdAt: r.createdAt,
      // 申请人可能已经在别处被开通了（或重复提交），界面要提示而不是再批一次
      alreadyPartner: !!r.isPartner,
      partnerTier: r.partnerTier,
    })),
    total: rows.length,
  })
}
