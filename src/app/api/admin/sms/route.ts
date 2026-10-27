import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { verificationCodes } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { maskPhone } from "@/lib/mask"
import { querySendDetails, type SmsDeliveryQueryResult } from "@/lib/aliyun-sms"
import { dayRange, todayShanghai } from "@/lib/sms-delivery"
import { and, desc, eq, gte, lt } from "drizzle-orm"

/**
 * 后台「短信回执」查询。
 *
 * 为什么需要它：2026-10-27 有个微信新用户在 /bind-phone 八分钟发了 4 条验证码、
 * 一条都没收到，接口全部 200。要回答「到底卡在哪一环」，唯一可信的证据是阿里云的
 * 投递回执 —— 而当时后台没有任何入口，只能临时写脚本登上服务器去查。
 *
 * 三种查询入口（都用同一个接口，靠参数区分）：
 *   · recent=1      —— 最近的发送记录（号码脱敏），用来发现「谁发了但没到」；
 *   · id=<记录id>   —— 从列表里点某一条，服务端用它反查完整号码再问阿里云，
 *                      完整号码不出后端（脱敏口径见 lib/mask）；
 *   · phone=&date=  —— 用户报障时直接按号码 + 日期查（运维最常用的那条路）。
 *
 * 日期必须是 **yyyyMMdd**：阿里云对 yyyy-MM-dd 不报错，只是返回 totalCount=0，
 * 看上去像「这天没发过短信」，那是最容易把排查带偏的坑（见 lib/aliyun-sms）。
 */

interface RecordRow {
  id: string
  phoneMasked: string | null
  bizId: string | null
  used: number
  createdAt: string
}

export async function GET(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth
  if (!db) return NextResponse.json({ error: "DB not configured" }, { status: 500 })
  const database = db

  const { searchParams } = new URL(request.url)
  const recent = searchParams.get("recent") === "1"
  const id = (searchParams.get("id") ?? "").trim().slice(0, 36)
  const phoneParam = (searchParams.get("phone") ?? "").trim()
  const date = (searchParams.get("date") ?? "").trim() || todayShanghai()

  // ── 模式 1：最近发送记录 ────────────────────────────────────────────────
  if (recent) {
    const rows = await database
      .select({
        id: verificationCodes.id,
        phone: verificationCodes.phone,
        bizId: verificationCodes.bizId,
        used: verificationCodes.used,
        createdAt: verificationCodes.createdAt,
      })
      .from(verificationCodes)
      .orderBy(desc(verificationCodes.createdAt))
      .limit(50)

    const records: RecordRow[] = rows.map((r) => ({
      id: r.id,
      phoneMasked: maskPhone(r.phone),
      bizId: r.bizId,
      used: Number(r.used),
      createdAt: r.createdAt.toISOString(),
    }))
    return NextResponse.json({ mode: "recent", records })
  }

  // ── 模式 2 / 3：按记录 id，或按号码 + 日期 ──────────────────────────────
  let phone = phoneParam
  if (!phone && id) {
    const [row] = await database
      .select({ phone: verificationCodes.phone })
      .from(verificationCodes)
      .where(eq(verificationCodes.id, id))
      .limit(1)
    phone = row?.phone ?? ""
  }
  if (!/^1[3-9]\d{9}$/.test(phone)) {
    return NextResponse.json({ error: "请输入有效的 11 位手机号" }, { status: 400 })
  }

  const range = dayRange(date)
  if (!range) {
    return NextResponse.json({ error: "日期格式应为 yyyyMMdd" }, { status: 400 })
  }

  // 我方记录（证明「发了」的那一侧）：有行 = 阿里云已受理并回了 OK
  const rows = await database
    .select({
      id: verificationCodes.id,
      phone: verificationCodes.phone,
      bizId: verificationCodes.bizId,
      used: verificationCodes.used,
      createdAt: verificationCodes.createdAt,
    })
    .from(verificationCodes)
    .where(
      and(
        eq(verificationCodes.phone, phone),
        gte(verificationCodes.createdAt, range.start),
        lt(verificationCodes.createdAt, range.end)
      )
    )
    .orderBy(desc(verificationCodes.createdAt))
    .limit(50)

  const records: RecordRow[] = rows.map((r) => ({
    id: r.id,
    phoneMasked: maskPhone(r.phone),
    bizId: r.bizId,
    used: Number(r.used),
    createdAt: r.createdAt.toISOString(),
  }))

  // 阿里云回执（证明「到没到」的那一侧）
  let delivery: SmsDeliveryQueryResult
  if (!process.env.ALIYUN_ACCESS_KEY_ID || !process.env.ALIYUN_ACCESS_KEY_SECRET) {
    delivery = { ok: false, error: "短信服务未配置（ALIYUN_ACCESS_KEY_*）" }
  } else {
    delivery = await querySendDetails(phone, date)
  }

  return NextResponse.json({
    mode: "detail",
    date,
    phoneMasked: maskPhone(phone),
    records,
    delivery,
  })
}
