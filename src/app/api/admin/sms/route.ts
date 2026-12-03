import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { verificationCodes } from "@/lib/db/schema"
import { requireAdmin } from "@/lib/admin-auth"
import { maskPhone } from "@/lib/mask"
import { getSmsCredentials, querySendDetails, type SmsDeliveryQueryResult } from "@/lib/aliyun-sms"
import { dayRange, todayShanghai } from "@/lib/sms-delivery"
import { and, desc, eq, gte, lt } from "drizzle-orm"

/**
 * 后台「短信回执」查询。
 *
 * 三种查询入口（都用同一个接口，靠参数区分）：
 *   · recent=1      —— 最近的发送记录（号码脱敏），用来发现「谁发了但没到」；
 *   · id=<记录id>   —— 从列表里点某一条，服务端用它反查完整号码与发送日期再问阿里云，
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
  const rawDate = (searchParams.get("date") ?? "").trim()
  const autoDate = searchParams.get("autoDate") === "1"
  let date = rawDate || todayShanghai()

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
      .select({
        phone: verificationCodes.phone,
        createdAt: verificationCodes.createdAt,
      })
      .from(verificationCodes)
      .where(eq(verificationCodes.id, id))
      .limit(1)
    phone = row?.phone ?? ""
    // 跨日点「查回执」防假阴性：未显式指定其它日期或传了 autoDate=1 时，对齐记录自身的上海日期
    if (row?.createdAt && (!rawDate || autoDate)) {
      date = todayShanghai(row.createdAt)
    }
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
        lt(verificationCodes.createdAt, range.end),
      ),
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

  // 阿里云回执（证明「到没到」的那一侧），返回前必须对每条回执的 phoneNum 做脱敏防泄露
  let delivery: SmsDeliveryQueryResult
  if (!getSmsCredentials()) {
    delivery = { ok: false, error: "短信服务未配置（ALIYUN_SMS_ACCESS_KEY_* / ALIYUN_ACCESS_KEY_*）" }
  } else {
    delivery = await querySendDetails(phone, date)
    if (delivery.ok) {
      delivery = {
        ...delivery,
        items: delivery.items.map((item) => ({
          ...item,
          phoneNum: maskPhone(item.phoneNum) ?? "",
        })),
      }
    }
  }

  return NextResponse.json({
    mode: "detail",
    date,
    phoneMasked: maskPhone(phone),
    records,
    delivery,
  })
}
