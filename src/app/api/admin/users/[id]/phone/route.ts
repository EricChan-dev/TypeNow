import { NextResponse } from "next/server"
import { eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"

/**
 * 按需取**一个**用户的完整手机号（列表页 / 详情页的「复制」按钮用）。
 *
 * 为什么不在列表接口里直接下发完整号码：列表一次 20 行，号码进了页面源码、
 * 截图或浏览器缓存就是 20 条泄露；而"复制"是单次、明确的动作，只把当时真正
 * 需要的那一个号码给出去。
 *
 * 取号要留痕：手机号是个人信息，事后必须能回答"谁在什么时候看了谁的电话"。
 * 审计里只记 `field: phone`（哪个字段），**不记号码本身** —— 审计表是多人可见的，
 * 不能成为手机号的第二个存放点。
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

  const { id } = await params
  const [row] = await db
    .select({ phone: users.phone, name: users.name })
    .from(users)
    .where(eq(users.id, id))
    .limit(1)
  if (!row) return NextResponse.json({ error: "用户不存在" }, { status: 404 })
  if (!row.phone) return NextResponse.json({ error: "该用户没有绑定手机号" }, { status: 404 })

  await logAdminAction(
    auth,
    {
      action: "reveal",
      targetType: "user",
      targetId: id,
      targetLabel: row.name,
      detail: { field: "phone" },
    },
    request,
  )

  // 号码绝不能被中间层缓存：no-store 之外再显式声明一次
  return NextResponse.json({ phone: row.phone }, { headers: { "cache-control": "no-store" } })
}
