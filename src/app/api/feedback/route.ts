import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { db } from "@/lib/db"
import { userFeedback, users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getOAGlobalAccessToken } from "@/lib/wechat"
import { checkRateLimit } from "@/lib/rate-limit"
import { isFeedbackCategory, isFeedbackSource } from "@/lib/feedback"
import { notifyFeedbackAccepted } from "@/lib/oa-notify"

const CATEGORY_LABELS: Record<string, string> = {
  bug: "🐛 Bug 反馈",
  feature: "✨ 功能建议",
  suggestion: "💡 使用建议",
  other: "📝 其他",
}

export async function POST(request: Request) {
  try {
    const session = await getSession()
    if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
    if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })

    // 每条反馈都会向管理员微信推送一条客服消息。此前没有任何限流，
    // 登录用户可无限刷推送（骚扰管理员并消耗公众号接口额度）。
    const rl = checkRateLimit("feedback", session.userId, 5, 10 * 60 * 1000)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `提交过于频繁，请${rl.retryAfter ?? 60}秒后再试` },
        { status: 429 },
      )
    }

    let body: { category?: string; content?: string; source?: string }
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: "请求格式错误" }, { status: 400 })
    }
    const { category, content } = body
  if (!content || typeof content !== "string" || content.trim().length === 0) {
    return NextResponse.json({ error: "请填写反馈内容" }, { status: 400 })
  }
  if (content.length > 500) {
    return NextResponse.json({ error: "内容不能超过 500 字" }, { status: 400 })
  }

  const validCategory = isFeedbackCategory(category) ? category : "other"
  // 来源由前端按当前路由上报，这里白名单校验：它只用于后台展示与分组，
  // 不参与权限判断，所以非法值回落 unknown 即可，不必报错中断提交
  const validSource = isFeedbackSource(body.source) ? body.source : "unknown"

  await db.insert(userFeedback).values({
    userId: session.userId,
    category: validCategory,
    content: content.trim(),
    source: validSource,
  })

  // 公众号模板：已受理（service notification，不是营销）。失败只记日志。
  await notifyFeedbackAccepted(session.userId, "问题反馈")

  const adminOpenid = process.env.WECHAT_FEEDBACK_ADMIN_OPENID
  if (adminOpenid) {
    try {
      const [userRow] = await db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1)

      const token = await getOAGlobalAccessToken()
      const label = CATEGORY_LABELS[validCategory] ?? validCategory
      const msgContent = `${label}\n用户: ${userRow?.name ?? "未知"}\n\n${content.trim()}`

      const wxRes = await fetch(
        `https://api.weixin.qq.com/cgi-bin/message/custom/send?access_token=${token}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            touser: adminOpenid,
            msgtype: "text",
            text: { content: msgContent },
          }),
        }
      )
      const wxData = await wxRes.json()
      if (wxData.errcode !== 0) {
        console.error("[feedback] WeChat push errcode:", wxData.errcode, wxData.errmsg)
      }
    } catch (e) {
      console.error("[feedback] WeChat push failed:", e)
    }
  }

  return NextResponse.json({ success: true })
  } catch (e) {
    console.error("[feedback]", e)
    return NextResponse.json({ error: "提交失败，请稍后重试" }, { status: 500 })
  }
}
