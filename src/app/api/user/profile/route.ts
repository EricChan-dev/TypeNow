import { NextRequest, NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { CHECK_IN_GOAL_MIN, clampCheckInGoal } from "@/lib/coins"
import { isDefaultAvatar } from "@/lib/avatars"

export async function PUT(request: NextRequest) {
  try {
    const session = await getSession()
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })

    let body: { name?: string; avatar?: string; checkInGoal?: number }
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
    }
    const { name, avatar, checkInGoal } = body

  const updates: Record<string, string | number> = {}

  if (typeof name === "string") {
    const trimmed = name.trim().slice(0, 100)
    if (trimmed.length > 0) updates.name = trimmed
  }

  if (typeof avatar === "string") {
    // 两种合法形态：自定义上传的 data:image/*（base64），或站内默认头像路径
    // （lib/avatars.ts 的猫咪九宫格 —— 首次登录 AvatarGate 与设置页同源）。
    const isDefault = isDefaultAvatar(avatar)
    if (!avatar.startsWith("data:image/") && !isDefault) {
      return NextResponse.json({ error: "非法图片格式" }, { status: 400 })
    }
    // base64 of 1.5MB file ≈ 2MB string（默认头像是站内路径，很短，无需体积校验）
    if (!isDefault && avatar.length > 2 * 1024 * 1024) {
      return NextResponse.json({ error: "图片过大，请压缩后上传" }, { status: 400 })
    }
    updates.avatar = avatar
  }

  if (typeof checkInGoal === "number") {
    // 打卡目标＝**当日练习句数**（语义见 lib/coins.ts）。
    // 下限必须取自那里，不能在本文件再写一份 —— 旧实现的 10~300 是"钻石数"
    // 时代的区间。**没有上限**：产品口径是「最高不设限」，写死一个上限会在
    // 用户设得更高时静默拒绝。
    if (!Number.isInteger(checkInGoal) || checkInGoal < CHECK_IN_GOAL_MIN) {
      return NextResponse.json(
        { error: `打卡目标不能低于 ${CHECK_IN_GOAL_MIN} 句` },
        { status: 400 },
      )
    }
    updates.checkInGoal = clampCheckInGoal(checkInGoal)
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "无变更" }, { status: 400 })
  }

  await db.update(users).set(updates).where(eq(users.id, session.userId))

  return NextResponse.json({ success: true })
  } catch (e) {
    console.error("[user/profile]", e)
    return NextResponse.json({ error: "更新个人信息失败" }, { status: 500 })
  }
}
