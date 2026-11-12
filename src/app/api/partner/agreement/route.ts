import { NextResponse } from "next/server"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { partnerAgreementAcceptances } from "@/lib/db/schema"
import { getSession } from "@/lib/auth/session"
import { PARTNER_AGREEMENT_HTML } from "@/lib/partner-agreement-snapshot"
import {
  PARTNER_AGREEMENT_CONTENT_HASH,
  PARTNER_AGREEMENT_VERSION,
  partnerAgreementAcceptanceValues,
} from "@/lib/partner-agreement"

export async function GET() {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  const [row] = await db
    .select({ acceptedAt: partnerAgreementAcceptances.acceptedAt })
    .from(partnerAgreementAcceptances)
    .where(
      and(
        eq(partnerAgreementAcceptances.userId, session.userId),
        eq(partnerAgreementAcceptances.version, PARTNER_AGREEMENT_VERSION),
        eq(partnerAgreementAcceptances.contentHash, PARTNER_AGREEMENT_CONTENT_HASH),
      ),
    )
    .limit(1)
  return NextResponse.json({
    accepted: !!row,
    version: PARTNER_AGREEMENT_VERSION,
    contentHash: PARTNER_AGREEMENT_CONTENT_HASH,
    acceptedAt: row?.acceptedAt ?? null,
    html: PARTNER_AGREEMENT_HTML,
  }, { headers: { "Cache-Control": "no-store" } })
}

export async function POST(request: Request) {
  if (!db) return NextResponse.json({ error: "服务未配置" }, { status: 500 })
  const session = await getSession()
  if (!session) return NextResponse.json({ error: "请先登录" }, { status: 401 })
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return NextResponse.json({ error: "请求格式不正确" }, { status: 415 })
  }
  const body = (await request.json().catch(() => null)) as
    | { accepted?: unknown; version?: unknown; contentHash?: unknown }
    | null
  if (body?.accepted !== true || body.version !== PARTNER_AGREEMENT_VERSION || body.contentHash !== PARTNER_AGREEMENT_CONTENT_HASH) {
    return NextResponse.json({ error: "请先阅读并确认当前版本协议", code: "AGREEMENT_VERSION_MISMATCH" }, { status: 409 })
  }
  await db
    .insert(partnerAgreementAcceptances)
    .ignore()
    .values(partnerAgreementAcceptanceValues(session.userId))
  return NextResponse.json({ ok: true, version: PARTNER_AGREEMENT_VERSION, contentHash: PARTNER_AGREEMENT_CONTENT_HASH })
}
