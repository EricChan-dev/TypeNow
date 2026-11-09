import { and, eq, isNull } from "drizzle-orm"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { DEFAULT_AVATAR } from "@/lib/avatars"

/**
 * 给「还没有头像」的老用户补一只猫（2026-11 产品决定）。
 *
 * 背景：以前首次登录会挂一个**不可关闭**的选头像遮罩（AvatarGate），用户刚进来
 * 先被迫做一个与学习目标无关的决定。现在改成开箱就给默认猫咪头像 ——
 * 但库里已有的一批用户 avatar 仍是 NULL，如果不回填，他们既不会看到旧的遮罩，
 * 头像位置又会一直是灰块，看起来像没登录。
 *
 * 幂等：只在 avatar IS NULL 时写（条件更新），并发请求最多各写一次同样的值；
 * 写失败不抛错 —— 头像只是展示，不该让首页 500。
 */
export async function ensureDefaultAvatar(
  userId: string,
  current: string | null | undefined,
): Promise<string | null> {
  if (current) return current
  try {
    if (!db) return DEFAULT_AVATAR
    await db
      .update(users)
      .set({ avatar: DEFAULT_AVATAR })
      .where(and(eq(users.id, userId), isNull(users.avatar)))
  } catch {
    /* 回填失败就先用默认值渲染，下次访问还会再试 */
  }
  return DEFAULT_AVATAR
}
