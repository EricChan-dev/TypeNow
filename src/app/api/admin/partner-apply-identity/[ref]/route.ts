import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { readApplicationIdentity, deleteApplicationIdentity } from "@/lib/partner-apply-identity"

const headers = { "Cache-Control": "no-store, private", "X-Content-Type-Options": "nosniff" }

async function authorize() {
  const admin = await requireAdmin()
  if (admin instanceof NextResponse) return admin
  // 身份资料仅向明确指定的审核员开放，不沿用开发管理员旁路。
  const reviewers = (process.env.PARTNER_APPLY_IDENTITY_REVIEWERS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
  if (admin.userId === "dev-admin" || !reviewers.includes(admin.userId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403, headers })
  }
  return admin
}

export async function GET(request: Request, { params }: { params: Promise<{ ref: string }> }) {
  const admin = await authorize()
  if (admin instanceof NextResponse) return admin
  try {
    const { ref } = await params
    const identity = await readApplicationIdentity(ref)
    if (!identity) return NextResponse.json({ error: "资料不存在、已删除或已过期" }, { status: 404, headers })
    console.info("[identity-audit] read", { reviewer: admin.userId, ref })
    await logAdminAction(
      admin,
      {
        action: "reveal",
        targetType: "partner_application",
        targetId: ref,
        detail: { field: "identity" },
      },
      request,
    )
    return NextResponse.json(identity, { headers })
  } catch {
    return NextResponse.json({ error: "资料暂不可用" }, { status: 503, headers })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ ref: string }> }) {
  const admin = await authorize()
  if (admin instanceof NextResponse) return admin
  try {
    const { ref } = await params
    await deleteApplicationIdentity(ref)
    console.info("[identity-audit] delete", { reviewer: admin.userId, ref })
    await logAdminAction(
      admin,
      {
        action: "delete",
        targetType: "partner_application",
        targetId: ref,
        detail: { field: "identity" },
      },
      request,
    )
    return NextResponse.json({ ok: true }, { headers })
  } catch {
    return NextResponse.json({ error: "删除失败" }, { status: 503, headers })
  }
}
