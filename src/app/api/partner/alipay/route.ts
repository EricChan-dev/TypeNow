import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { getSession } from "@/lib/auth/session"
import { bindAlipayRoyaltyRelation, isAlipayConfigured } from "@/lib/alipay"
import { isAlipayChannelDisabled } from "@/lib/alipay-channel"
import { loadChannelConfig } from "@/lib/channel-config"

/**
 * 合伙人收款支付宝绑定。
 *
 * 为什么账号和实名都要：支付宝分账（transfer 给 loginName）要求收款方
 * 姓名与账户实名一致，填错会在第一次分账时才失败 —— 那时候钱已经在
 * 平台账户里、用户还以为「当场到账」。所以这里就要求两个都填，且在
 * 支付宝可用时立刻尝试绑定分账关系（绑不上的话这笔以后也分不出去）。
 *
 * 账号只做**脱敏回显**，明文不返回给前端。
 */

function maskAccount(account: string): string {
  if (account.includes("@")) {
    const [name, domain] = account.split("@")
    const head = name.slice(0, 2)
    return `${head}***@${domain}`
  }
  return account.length > 6 ? `${account.slice(0, 3)}****${account.slice(-4)}` : account
}

function maskName(name: string): string {
  if (name.length <= 1) return name
  return `${name[0]}${"*".repeat(Math.max(1, name.length - 1))}`
}

/** 支付侧的支付宝停了，不等于出款也停 —— 见 page.tsx 的同一条注释。 */
function bindingClosed(): boolean {
  return isAlipayChannelDisabled() && !loadChannelConfig().payoutAlipayEnabled
}

export async function GET() {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })
  if (bindingClosed()) {
    return NextResponse.json(
      { error: "收款支付宝暂未开放，佣金统一走微信提现", code: "ALIPAY_DISABLED" },
      { status: 503 },
    )
  }

  const [row] = await db
    .select({
      account: users.alipayAccount,
      realName: users.alipayRealName,
      boundAt: users.alipayBoundAt,
      relationBound: users.alipayRelationBound,
    })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  return NextResponse.json({
    bound: !!row?.account && !!row?.realName,
    account: row?.account ? maskAccount(row.account) : null,
    realName: row?.realName ? maskName(row.realName) : null,
    bound_at: row?.boundAt ?? null,
    relation_bound: !!row?.relationBound,
    alipay_ready: isAlipayConfigured(),
  })
}

export async function POST(request: Request) {
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })
  if (bindingClosed()) {
    return NextResponse.json(
      { error: "收款支付宝暂未开放，佣金统一走微信提现", code: "ALIPAY_DISABLED" },
      { status: 503 },
    )
  }

  const body = (await request.json().catch(() => ({}))) as { account?: string; realName?: string }
  const account = (body.account ?? "").trim()
  const realName = (body.realName ?? "").trim()

  if (!/^[^\s@]{3,100}$/.test(account)) {
    return NextResponse.json({ error: "请填写支付宝登录账号（手机号或邮箱）" }, { status: 400 })
  }
  if (!/^[\u4e00-\u9fa5·]{2,32}$/.test(realName)) {
    return NextResponse.json({ error: "请填写与支付宝实名一致的姓名" }, { status: 400 })
  }

  const [user] = await db
    .select({ isPartner: users.isPartner })
    .from(users)
    .where(eq(users.id, session.userId))
    .limit(1)

  if (!user?.isPartner) {
    return NextResponse.json({ error: "只有合伙人可以绑定收款账号" }, { status: 403 })
  }

  await db
    .update(users)
    .set({ alipayAccount: account, alipayRealName: realName, alipayBoundAt: new Date() })
    .where(eq(users.id, session.userId))

  // 账号存下来了不等于「能分账」：关系没绑，settle 会直接报错。
  // 支付宝还没配置时也照常保存（商户号下来后会自动重试绑定）。
  //
  // 分账关系只在**支付侧支付宝开着**时才有意义；出款（单笔转账）用的是账号+实名，
  // 不需要这条关系。支付侧已停用时跳过绑定，避免对着已停用的产品发无意义的请求。
  let relationBound = false
  if (isAlipayConfigured() && !isAlipayChannelDisabled()) {
    try {
      const bind = await bindAlipayRoyaltyRelation({
        outRequestNo: `bind-${session.userId}`,
        account,
        name: realName,
      })
      relationBound = bind.code === "10000" || /已(经)?绑定|exist/i.test(bind.subMsg ?? bind.msg ?? "")
      if (!relationBound) {
        console.error(
          `[partner/alipay] 分账关系绑定失败 user=${session.userId} code=${bind.code} msg=${bind.msg} sub=${bind.subCode}/${bind.subMsg}`,
        )
      }
    } catch (err) {
      console.error("[partner/alipay] 绑定分账关系异常:", err)
    }
    await db
      .update(users)
      .set({ alipayRelationBound: relationBound ? 1 : 0 })
      .where(eq(users.id, session.userId))
  }

  return NextResponse.json({ ok: true, relation_bound: relationBound, alipay_ready: isAlipayConfigured() })
}
