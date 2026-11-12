import { NextResponse } from "next/server"
import { secretMatches } from "@/lib/cron-secret"
import { cleanupApplicationIdentities } from "@/lib/partner-apply-identity"

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET ?? ""
  if (!secret || !secretMatches(request.headers.get("x-cron-secret"), secret)) return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  try { return NextResponse.json({ ok: true, removed: await cleanupApplicationIdentities() }) }
  catch { return NextResponse.json({ error: "清理失败，请检查密钥及文件权限" }, { status: 503 }) }
}
