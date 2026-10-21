import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { taskLogs, users } from "@/lib/db/schema"
import { and, desc, eq, inArray } from "drizzle-orm"

/**
 * 「邀请记录」接口：普通用户查看自己邀请了谁、拿到了多少天。
 *
 * 背景（2026-10-21 用户提问）：此前普通用户只有一个「复制邀请链接」的分享卡，
 * 邀请了谁、每天 +1 攒到哪里去，全无入口 —— 站内通知（pushNotice）链接的
 * /home/partner 又是合伙人门控页，免费用户点了进不去。本接口 + 首页的
 * 邀请记录弹窗补上这个入口。
 *
 * 数据口径：
 *   - 被邀请人列表：users.referred_by = 我（注册时写入，见 verify-code 注册流程）
 *   - 我拿到的天数：task_logs 里 task_type IN (invite_register, invite_purchase)
 *     的 reward_amount 求和 —— 口径就是「邀请人本人实际拿到的天数」
 *     （合伙人版邀请人记 0，见 lib/auth/invite.ts:88）
 *   - 每个被邀请人的 rewardDays = 注册档 + 首购档两笔之和（记账缺失记 0，
 *     不臆造数字）
 */
export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

  const [me, ledger] = await Promise.all([
    db
      .select({
        inviteCode: users.inviteCode,
        proExpires: users.proExpires,
      })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1),
    db
      .select({
        taskType: taskLogs.taskType,
        rewardAmount: taskLogs.rewardAmount,
        refId: taskLogs.refId,
        createdAt: taskLogs.createdAt,
      })
      .from(taskLogs)
      .where(
        and(
          eq(taskLogs.userId, session.userId),
          inArray(taskLogs.taskType, ["invite_register", "invite_purchase"]),
        ),
      )
      .orderBy(desc(taskLogs.createdAt)),
  ])

  // 被邀请人列表按注册时间倒序；头像/昵称脱敏交给展示层（这里只下发
  // name/avatar，绝不下发手机号、邮箱）。
  const invited = await db
    .select({
      id: users.id,
      name: users.name,
      avatar: users.avatar,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.referredBy, session.userId))
    .orderBy(desc(users.createdAt))

  // refId -> 我从这位被邀请人身上拿到的天数（注册档 + 首购档）。
  const rewardByRef = new Map<string, number>()
  let daysEarned = 0
  for (const row of ledger) {
    if (!row.refId) continue
    rewardByRef.set(row.refId, (rewardByRef.get(row.refId) ?? 0) + row.rewardAmount)
    daysEarned += row.rewardAmount
  }

  return NextResponse.json({
    inviteCode: me[0]?.inviteCode ?? null,
    proExpires: me[0]?.proExpires?.toISOString() ?? null,
    daysEarned,
    invitedUsers: invited.map((u) => ({
      name: u.name || "微信用户",
      avatar: u.avatar ?? null,
      registeredAt: u.createdAt.toISOString(),
      rewardDays: rewardByRef.get(u.id) ?? 0,
    })),
  })
}
