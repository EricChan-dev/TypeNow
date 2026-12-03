/**
 * 后台上传课程封面。
 *
 * 限额、魔数核对、内容寻址落盘的实现在 `lib/cover-upload`（孵化间的会员封面
 * 走同一份规则）。这里做后台鉴权与管理端审计留痕。
 */
import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/admin-auth"
import { logAdminAction } from "@/lib/admin-audit"
import { handleCoverUpload } from "@/lib/cover-upload"

export async function POST(request: Request) {
  const auth = await requireAdmin()
  if (auth instanceof NextResponse) return auth

  const res = await handleCoverUpload(request)
  if (res.ok) {
    const body = (await res.clone().json().catch(() => null)) as { url?: string } | null
    await logAdminAction(
      auth,
      {
        action: "upload",
        targetType: "cover_image",
        targetLabel: body?.url ?? "cover",
        detail: { url: body?.url ?? null },
      },
      request,
    )
  }

  return res
}
